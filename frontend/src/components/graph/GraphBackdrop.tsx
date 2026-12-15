import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react'
import type { BackdropLandmark } from '../../graph/pathogenBackdrop'
import { BACKDROP_DEFAULT_INK, estimateLabelWidth } from '../../graph/pathogenBackdrop'
import type { BackdropRelationship } from '../../graph/backdrop/namePlacement'
import {
  backdropNameFont,
  computeBackdropNames,
  refreshBackdropNameDecoration,
} from '../../graph/backdrop/pathogenNames'
import {
  createBackdropLayers,
  paintBackdropLayers,
  resolveBackdropBackground,
  resolveBackdropGridInk,
  type BackdropName,
  type BackdropNodeReader,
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

/** How long freshly placed names take to fade in, in milliseconds. */
export const BACKDROP_NAME_FADE_IN_MS = 300

/** Imperative handle used by the graph canvas to drive the backdrop. */
export interface GraphBackdropHandle {
  /**
   * Paints the backdrop synchronously — once — from the current NVL viewport, or from
   * an explicit viewport snapshot when NVL's own state has not committed yet (wheel
   * zoom and pan callbacks report the final pan/zoom before NVL applies it on the
   * next frame). Frame orchestration lives in the repaint scheduler in `GraphCanvas`.
   */
  repaint: (viewport?: NvlViewportSnapshot) => void
  /**
   * Tells the backdrop that the layout has settled. Names are placed from the settled
   * node positions the first time this is called for a `placementKey`, then stay
   * where they are until the key changes.
   */
  settle: () => void
}

/** Props for the layered map backdrop painted behind the NVL canvas. */
export interface GraphBackdropProps {
  /** Pinned pathogen landmarks whose names the names layer paints. */
  landmarks: ReadonlyArray<BackdropLandmark>
  /** Reads the live NVL zoom and pan. */
  getViewport: NvlViewportReader
  /** Reads NVL node positions and radii when the layout settles. */
  getNodes: BackdropNodeReader
  /** Visible relationships between the visible nodes (cluster membership input). */
  relationships: ReadonlyArray<BackdropRelationship>
  /**
   * Identity of the map the names belong to (graph content, pins, layout mode). Names
   * are placed once per key; while the key is unchanged they never move, whatever
   * the viewport or layer visibility does. A new key hides the names until the next
   * settled layout places them again.
   */
  placementKey: string
  /**
   * Schedules a repaint through the owner's frame scheduler. The backdrop's own
   * triggers (prop changes, resizes, theme switches, name fade-in) use it so they
   * coalesce with pan and zoom repaints; without it they paint synchronously.
   */
  requestRepaint?: () => void
  /** Imperative handle for repaints and layout-settled notifications. */
  ref?: Ref<GraphBackdropHandle>
}

/** Names placed for one `placementKey`, with the time they were placed. */
interface NamePlacement {
  key: string
  names: BackdropName[]
  placedAt: number
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

/** Measures backdrop text on the canvas, with a deterministic fallback in jsdom. */
function measureCanvasText(
  context: CanvasRenderingContext2D | null,
  text: string,
  fontSize: number,
): number {
  if (context !== null && typeof context.measureText === 'function') {
    context.font = backdropNameFont(fontSize)
    const measured = context.measureText(text).width
    if (Number.isFinite(measured) && measured > 0) {
      return measured
    }
  }
  return estimateLabelWidth(text, fontSize)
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

/** Theme colours read from computed styles; cached until the theme changes. */
interface BackdropThemeColours {
  ink: string
  gridInk: string
  background: string
}

/**
 * Map-like backdrop behind the NVL canvas, built from ordered layers (a world-space
 * grid and pathogen names). It behaves like one large static canvas: the grid and
 * the names are fixed in world coordinates and only pan and scale with the graph.
 *
 * Names are placed once per settled layout ({@link GraphBackdropHandle.settle}) and
 * never move on their own. The owning canvas repaints imperatively through
 * {@link GraphBackdropHandle.repaint}; no repaint ever re-renders the tree.
 */
export function GraphBackdrop({
  landmarks,
  getViewport,
  getNodes,
  relationships,
  placementKey,
  requestRepaint,
  ref,
}: GraphBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Ordered layer pipeline, created once; layers themselves are stateless.
  const layers = useMemo(() => createBackdropLayers(), [])
  // Computed-style reads are cached between paints (`null` means stale); the theme
  // observer invalidates them.
  const themeColoursRef = useRef<BackdropThemeColours | null>(null)
  const placementRef = useRef<NamePlacement | null>(null)
  // Latest props for imperative calls, which run outside the render cycle.
  const latestRef = useRef({
    landmarks,
    getViewport,
    getNodes,
    relationships,
    placementKey,
    requestRepaint,
  })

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
    // Clear first, so a cleared graph never leaves a stale grid or name behind.
    context.clearRect(0, 0, width, height)

    themeColoursRef.current ??= {
      ink: resolveInk(canvas),
      gridInk: resolveBackdropGridInk(canvas),
      background: resolveBackdropBackground(canvas),
    }

    // Names belong to the map they were placed for. Hidden pathogens hide their label;
    // filter changes refresh its metadata imperatively without moving the settled box.
    const { landmarks: currentLandmarks, placementKey: currentKey } = latestRef.current
    const placement = placementRef.current
    let names: BackdropName[] = []
    let namesOpacity = 1
    if (placement !== null && placement.key === currentKey) {
      const visible = new Map(currentLandmarks.map((landmark) => [landmark.id, landmark]))
      const visibleNames: BackdropName[] = []
      for (let index = 0; index < placement.names.length; index += 1) {
        const name = placement.names[index]
        const landmark = visible.get(name.id)
        if (landmark === undefined) {
          // Keep the settled placement so a temporarily hidden landmark can reappear.
          continue
        }
        if (name.landmark !== landmark) {
          // Cache the refreshed object: later pan/zoom frames reuse it without measuring.
          placement.names[index] = refreshBackdropNameDecoration(
            name,
            landmark,
            (text, fontSize) => measureCanvasText(context, text, fontSize),
          )
        }
        visibleNames.push(placement.names[index])
      }
      names = visibleNames
      if (latestRef.current.requestRepaint !== undefined) {
        namesOpacity = Math.min(1, Math.max(0, (now() - placement.placedAt) / BACKDROP_NAME_FADE_IN_MS))
      }
    }

    paintBackdropLayers(layers, {
      ctx: context,
      viewport: { ...viewport, width, height, devicePixelRatio },
      ...themeColoursRef.current,
      names,
      namesOpacity,
    })

    // Keep painting until a fresh placement has fully faded in.
    if (names.length > 0 && namesOpacity < 1) {
      latestRef.current.requestRepaint?.()
    }
  }, [layers])

  // The backdrop's own triggers go through the owner's scheduler when one is given.
  const scheduleOwnRepaint = useCallback(() => {
    const schedule = latestRef.current.requestRepaint
    if (schedule === undefined) {
      paint()
    } else {
      schedule()
    }
  }, [paint])

  const settle = useCallback(() => {
    const { landmarks: currentLandmarks, getNodes: readNodes, relationships: currentRelationships, placementKey: key } =
      latestRef.current
    if (placementRef.current?.key === key) {
      return
    }

    const nodes = readNodes()
    if (nodes.size === 0 && currentLandmarks.length > 0) {
      // NVL has no positions yet; the next settled layout places the names.
      return
    }

    const context = canvasRef.current?.getContext('2d') ?? null
    const measure = (name: string, fontSize: number): number =>
      measureCanvasText(context, name, fontSize)

    placementRef.current = {
      key,
      names: computeBackdropNames(currentLandmarks, nodes, currentRelationships, measure),
      placedAt: now(),
    }
    scheduleOwnRepaint()
  }, [scheduleOwnRepaint])

  useImperativeHandle(ref, () => ({ repaint: paint, settle }), [paint, settle])

  // Repaint when the landmarks or the map identity change: a new key hides the names
  // until the next settled layout, and hidden pathogens drop their name.
  useEffect(() => {
    latestRef.current = { landmarks, getViewport, getNodes, relationships, placementKey, requestRepaint }
    scheduleOwnRepaint()
  }, [scheduleOwnRepaint, landmarks, getViewport, getNodes, relationships, placementKey, requestRepaint])

  // Container resizes change both the canvas resolution and the projection.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(() => scheduleOwnRepaint())
    observer.observe(canvas)

    return () => observer.disconnect()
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
