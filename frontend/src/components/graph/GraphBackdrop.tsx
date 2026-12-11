import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react'
import type { BackdropLandmark } from '../../graph/pathogenBackdrop'
import { BACKDROP_DEFAULT_INK } from '../../graph/pathogenBackdrop'
import { createClusterAssigner } from '../../graph/backdrop/clusterAssignments'
import { createLabelSmoother } from '../../graph/backdrop/labelSmoothing'
import type { BackdropRelationship } from '../../graph/backdrop/namePlacement'
import {
  createBackdropLayers,
  paintBackdropLayers,
  resolveBackdropBackground,
  resolveBackdropGridInk,
  type BackdropNodeReader,
  type BackdropObstacle,
} from '../../graph/backdrop/pipeline'

/** Live NVL viewport snapshot used while painting the backdrop. */
export interface NvlViewportSnapshot {
  /** NVL zoom from `NVL.getScale()`. */
  zoom: number
  /** Layout-space x coordinate shown at the container center (`NVL.getPan().x`). */
  panX: number
  /** Layout-space y coordinate shown at the container center (`NVL.getPan().y`). */
  panY: number
}

/**
 * Reads the live NVL viewport. Returns `null` while NVL is not initialized yet, in
 * which case the backdrop is left untouched.
 */
export type NvlViewportReader = () => NvlViewportSnapshot | null

/** Imperative handle used by the graph canvas to repaint the backdrop. */
export interface GraphBackdropHandle {
  /**
   * Paints the backdrop synchronously — once — from the current NVL viewport, or from
   * an explicit viewport snapshot when NVL's own state has not committed yet (wheel
   * zoom and pan callbacks report the final pan/zoom before NVL applies it on the
   * next frame).
   *
   * Frame-accurate repainting during viewport animations and layout is driven by the
   * repaint scheduler in `GraphCanvas.tsx`, which coalesces repaint requests into at
   * most one paint per animation frame and keeps painting while a continuous reason
   * (zoom transition, layout) is active.
   */
  repaint: (viewport?: NvlViewportSnapshot) => void
}

/** Props for the layered map backdrop painted behind the NVL canvas. */
export interface GraphBackdropProps {
  /** Pinned pathogen landmarks whose names the names layer paints. */
  landmarks: ReadonlyArray<BackdropLandmark>
  /** Reads the live NVL zoom and pan. */
  getViewport: NvlViewportReader
  /** Reads live NVL node positions and radii for cluster-aware label placement. */
  getNodes: BackdropNodeReader
  /** Visible relationships between the visible nodes (cluster membership input). */
  relationships: ReadonlyArray<BackdropRelationship>
  /**
   * Schedules a repaint through the owner's frame scheduler. The backdrop's own
   * triggers (prop changes, resizes, theme switches) use it so they coalesce with
   * pan, zoom, and layout repaints; without it they paint synchronously.
   */
  requestRepaint?: () => void
  /** Imperative handle for repaints on pan, zoom, and layout events. */
  ref?: Ref<GraphBackdropHandle>
}

/**
 * Resolves the mural ink from the element's theme-aware `color`, falling back to the
 * default ink when no style engine is available (e.g. in jsdom).
 */
function resolveInk(canvas: HTMLCanvasElement): string {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return BACKDROP_DEFAULT_INK
  }

  const declared = window.getComputedStyle(canvas).color

  return declared !== '' && declared !== 'transparent' ? declared : BACKDROP_DEFAULT_INK
}

/** Selector for the floating UI panels painted above the backdrop. */
const OVERLAY_PANEL_SELECTOR = '.graph-key, .graph-minimap, .graph-controls'

/** The floating UI panels inside the canvas host that owns `canvas`. */
function overlayPanels(canvas: HTMLCanvasElement): Element[] {
  const host = canvas.closest('.graph-canvas')
  return host === null ? [] : Array.from(host.querySelectorAll(OVERLAY_PANEL_SELECTOR))
}

/** Theme colours read from computed styles; cached until the theme changes. */
interface BackdropThemeColours {
  ink: string
  gridInk: string
  background: string
}

/**
 * Collects the floating UI panels above the backdrop (graph key, minimap, toolbar) as
 * canvas-relative rectangles, so name placement never slides a label underneath them.
 * jsdom reports zero-sized rects, which are skipped (no obstacles in tests).
 */
function overlayObstacles(canvas: HTMLCanvasElement): BackdropObstacle[] {
  const canvasRect = canvas.getBoundingClientRect()
  const obstacles: BackdropObstacle[] = []
  for (const element of overlayPanels(canvas)) {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      continue
    }
    obstacles.push({
      left: rect.left - canvasRect.left,
      right: rect.right - canvasRect.left,
      top: rect.top - canvasRect.top,
      bottom: rect.bottom - canvasRect.top,
    })
  }

  return obstacles
}

/**
 * Zoomable-map backdrop behind the NVL canvas, built from ordered layers (a world-space
 * dot grid and cluster-aware pathogen names). Everything on the canvas moves and scales
 * exactly with pan and zoom.
 *
 * The canvas owning this component repaints imperatively through
 * {@link GraphBackdropHandle.repaint}; no repaint ever re-renders the tree. Repaint
 * scheduling (coalescing to one paint per animation frame and following viewport
 * animations) lives in the repaint scheduler owned by `GraphCanvas.tsx`.
 */
export function GraphBackdrop({
  landmarks,
  getViewport,
  getNodes,
  relationships,
  requestRepaint,
  ref,
}: GraphBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Ordered layer pipeline, created once; layers themselves are stateless.
  const layers = useMemo(() => createBackdropLayers(), [])
  // Cached cluster-assignment reader: recomputes `assignClusters` only when the visible
  // graph or pin identity changes, never per paint while positions move.
  const clusterSceneRef = useRef<ReturnType<typeof createClusterAssigner>>(createClusterAssigner())
  // Per-frame label smoothing state (dead zone, easing, snapping), kept across paints.
  const smootherRef = useRef(createLabelSmoother())
  // Computed-style reads and panel measurements are cached between paints (`null`
  // means stale) so follow loops never force style or layout work every frame. The
  // theme observer invalidates the colours; resize and panel observers the obstacles.
  const themeColoursRef = useRef<BackdropThemeColours | null>(null)
  const obstaclesRef = useRef<BackdropObstacle[] | null>(null)
  // Latest props for imperative repaints, which run outside the render cycle.
  const latestRef = useRef({ landmarks, getViewport, getNodes, relationships, requestRepaint })

  const paint = useCallback((viewportOverride?: NvlViewportSnapshot) => {
    const canvas = canvasRef.current
    if (canvas === null) {
      return
    }

    // A zero-sized container (hidden, or jsdom) means there is nothing to paint;
    // bail before touching the NVL viewport or a 2D context.
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) {
      return
    }

    // Without a viewport (NVL mounted but not ready yet) the previous frame stays.
    const viewport = viewportOverride ?? latestRef.current.getViewport()
    if (viewport === null) {
      return
    }

    const context = canvas.getContext('2d')
    if (context === null) {
      return
    }

    const devicePixelRatio = window.devicePixelRatio || 1
    const drawingWidth = Math.round(width * devicePixelRatio)
    const drawingHeight = Math.round(height * devicePixelRatio)
    if (canvas.width !== drawingWidth) {
      canvas.width = drawingWidth
    }
    if (canvas.height !== drawingHeight) {
      canvas.height = drawingHeight
    }

    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    // Clear first, so a cleared graph never leaves a stale dot grid or name behind.
    context.clearRect(0, 0, width, height)

    const fullViewport = { ...viewport, width, height, devicePixelRatio }
    const nodes = latestRef.current.getNodes()
    const scene = clusterSceneRef.current(
      latestRef.current.landmarks,
      nodes,
      latestRef.current.relationships,
    )
    // The first paint after a graph change snaps the labels to their new targets
    // instead of easing there from stale positions.
    if (scene.changed) {
      smootherRef.current.reset()
    }
    smootherRef.current.beginFrame(
      fullViewport,
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : 0,
    )

    themeColoursRef.current ??= {
      ink: resolveInk(canvas),
      gridInk: resolveBackdropGridInk(canvas),
      background: resolveBackdropBackground(canvas),
    }
    obstaclesRef.current ??= overlayObstacles(canvas)

    paintBackdropLayers(layers, {
      ctx: context,
      viewport: fullViewport,
      ...themeColoursRef.current,
      landmarks: latestRef.current.landmarks,
      nodes,
      relationships: latestRef.current.relationships,
      clusters: scene.assignments,
      smoother: smootherRef.current,
      obstacles: obstaclesRef.current,
    })
  }, [layers])

  // A repaint paints exactly one frame. The repaint scheduler in `GraphCanvas.tsx`
  // owns frame orchestration: it coalesces requests and follows animations.
  const repaint = useCallback(
    (viewportOverride?: NvlViewportSnapshot) => {
      paint(viewportOverride)
    },
    [paint],
  )

  useImperativeHandle(ref, () => ({ repaint }), [repaint])

  // The backdrop's own triggers go through the owner's scheduler when one is given.
  const scheduleOwnRepaint = useCallback(() => {
    const schedule = latestRef.current.requestRepaint
    if (schedule === undefined) {
      repaint()
    } else {
      schedule()
    }
  }, [repaint])

  // Repaint when the landmark set or the visible relationships change (new comparison,
  // filters, expansion, or layout mode).
  useEffect(() => {
    latestRef.current = { landmarks, getViewport, getNodes, relationships, requestRepaint }
    scheduleOwnRepaint()
  }, [scheduleOwnRepaint, landmarks, getViewport, getNodes, relationships, requestRepaint])

  // Container and panel resizes change the canvas resolution, the projection, and
  // where the floating panels sit. Panels mounting or unmounting (graph key, minimap,
  // toolbar) also move the obstacles, so the panel set is re-observed on DOM changes.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || typeof ResizeObserver === 'undefined') {
      return
    }

    const invalidateObstacles = () => {
      obstaclesRef.current = null
      scheduleOwnRepaint()
    }
    const resizeObserver = new ResizeObserver(invalidateObstacles)
    const observePanels = () => {
      resizeObserver.disconnect()
      resizeObserver.observe(canvas)
      for (const panel of overlayPanels(canvas)) {
        resizeObserver.observe(panel)
      }
    }
    observePanels()

    const host = canvas.closest('.graph-canvas')
    const panelObserver =
      host === null || typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(() => {
            observePanels()
            invalidateObstacles()
          })
    panelObserver?.observe(host as Element, { childList: true, subtree: true })

    return () => {
      resizeObserver.disconnect()
      panelObserver?.disconnect()
    }
  }, [scheduleOwnRepaint])

  // Theme switches change the computed grid ink, name ink, and halo background without
  // touching the canvas itself: the app and the MCP widget swap the `ndl-theme-*` class
  // on an ancestor shell, and MCP hosts set `data-theme`, a `dark` class, or inline
  // CSS variables (`style`) on the document element. Watch those attributes on the
  // ancestor chain (not the subtree, so unrelated UI class churn never repaints).
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || typeof MutationObserver === 'undefined') {
      return
    }

    const observer = new MutationObserver(() => {
      themeColoursRef.current = null
      scheduleOwnRepaint()
    })
    for (let element = canvas.parentElement; element !== null; element = element.parentElement) {
      observer.observe(element, {
        attributes: true,
        attributeFilter: element === document.documentElement
          ? ['class', 'data-theme', 'style']
          : ['class', 'data-theme'],
      })
    }

    return () => observer.disconnect()
  }, [scheduleOwnRepaint])

  return <canvas ref={canvasRef} className="graph-backdrop" aria-hidden="true" />
}

export default GraphBackdrop
