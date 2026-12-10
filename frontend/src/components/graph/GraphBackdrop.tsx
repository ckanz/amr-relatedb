import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react'
import type { BackdropLandmark } from '../../graph/pathogenBackdrop'
import { BACKDROP_DEFAULT_INK } from '../../graph/pathogenBackdrop'
import {
  createBackdropLayers,
  paintBackdropLayers,
  resolveBackdropBackground,
  resolveBackdropGridInk,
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

/** Imperative handle used by the graph canvas to repaint the backdrop. */
export interface GraphBackdropHandle {
  /**
   * Paints the backdrop synchronously from the current NVL viewport, or from an explicit
   * viewport snapshot when NVL's own state has not committed yet (wheel zoom and pan
   * callbacks report the final pan/zoom before NVL applies it on the next frame). A
   * repaint also starts the follow loop, which keeps repainting on every animation
   * frame while the viewport or node positions keep changing — so animated fits, zoom
   * transitions, and layout steps are all followed frame by frame.
   */
  repaint: (viewport?: NvlViewportSnapshot) => void
}

/**
 * Minimum time, in milliseconds, that a repaint kick keeps the follow loop alive even
 * while nothing has changed yet. Animated fits and zoom transitions start moving a
 * frame or two after they are requested; without this window the loop could stop
 * before the animation's first step.
 */
export const BACKDROP_FOLLOW_MS = 800

/** Props for the layered map backdrop painted behind the NVL canvas. */
export interface GraphBackdropProps {
  /** Pinned pathogen landmarks whose names the names layer paints. */
  landmarks: ReadonlyArray<BackdropLandmark>
  /** Reads the live NVL zoom and pan. */
  getViewport: NvlViewportReader
  /** Reads live NVL node positions and radii for cluster-aware label placement. */
  getNodes: BackdropNodeReader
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

/**
 * Cheap change signature for a node snapshot map, letting the follow loop detect when
 * the layout is still moving without keeping per-frame React state.
 */
function nodePositionsSignature(nodes: ReadonlyMap<string, { x: number; y: number; radius: number }>): string {
  let checksum = 0
  let index = 0
  for (const node of nodes.values()) {
    checksum += (node.x + node.y + node.radius) * (index % 2 === 0 ? 1 : -1)
    index += 1
  }

  return `${nodes.size}:${checksum}`
}

/**
 * Zoomable-map backdrop behind the NVL canvas, built from ordered layers (a world-space
 * dot grid and cluster-aware pathogen names). Everything on the canvas moves and scales
 * exactly with pan and zoom.
 *
 * The canvas owning this component repaints imperatively through
 * {@link GraphBackdropHandle.repaint}; each repaint starts a follow loop that keeps
 * painting on every animation frame while the viewport or live node positions keep
 * changing, then stops when the scene settles. No repaint ever re-renders the tree.
 */
export function GraphBackdrop({ landmarks, getViewport, getNodes, ref }: GraphBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Ordered layer pipeline, created once; layers themselves are stateless.
  const layers = useMemo(() => createBackdropLayers(), [])
  // Latest props for imperative repaints, which run outside the render cycle.
  const latestRef = useRef({ landmarks, getViewport, getNodes })
  // Pending follow-loop animation frame, plus the last painted state signature and the
  // time until which a repaint kick keeps the loop alive even before anything moves.
  const frameRef = useRef<number | null>(null)
  const signatureRef = useRef('')
  const keepAliveUntilRef = useRef(0)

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

    const viewport = viewportOverride ?? latestRef.current.getViewport()
    if (viewport === null) {
      return
    }

    paintBackdropLayers(layers, {
      ctx: context,
      viewport: { ...viewport, width, height, devicePixelRatio },
      ink: resolveInk(canvas),
      gridInk: resolveBackdropGridInk(canvas),
      background: resolveBackdropBackground(canvas),
      landmarks: latestRef.current.landmarks,
      nodes: latestRef.current.getNodes(),
    })
  }, [layers])

  // The follow loop repaints every animation frame while the viewport or node positions
  // keep changing (animated fits, zoom transitions, layout steps) and stops after the
  // keep-alive window once the scene settles. `frameCallbackRef` breaks the otherwise
  // circular reference between the frame callback and its own rescheduling.
  const frameCallbackRef = useRef<() => void>(() => {})
  const frame = useCallback(() => {
    frameRef.current = null
    // A hidden or zero-sized canvas has nothing to follow; the resize observer kicks
    // the loop again once the container gets a size.
    const canvas = canvasRef.current
    if (
      canvas === null ||
      canvas.clientWidth === 0 ||
      canvas.clientHeight === 0 ||
      typeof requestAnimationFrame !== 'function'
    ) {
      return
    }

    paint()
    const viewport = latestRef.current.getViewport()
    const signature =
      viewport === null
        ? 'no-viewport'
        : `${viewport.zoom}|${viewport.panX}|${viewport.panY}|${nodePositionsSignature(latestRef.current.getNodes())}`
    const changed = signature !== signatureRef.current
    signatureRef.current = signature
    const now = typeof performance === 'undefined' ? Date.now() : performance.now()
    if (changed || now < keepAliveUntilRef.current) {
      frameRef.current = requestAnimationFrame(() => frameCallbackRef.current())
    }
  }, [paint])

  useEffect(() => {
    frameCallbackRef.current = frame
  }, [frame])

  const scheduleFrame = useCallback(() => {
    if (frameRef.current === null && typeof requestAnimationFrame === 'function') {
      frameRef.current = requestAnimationFrame(() => frameCallbackRef.current())
    }
  }, [])

  const repaint = useCallback(
    (viewportOverride?: NvlViewportSnapshot) => {
      paint(viewportOverride)
      // Invalidate the signature so the follow loop keeps repainting until the
      // viewport and node positions settle, and keep the loop alive long enough for
      // animated fits and zoom transitions to start moving after the kick.
      signatureRef.current = ''
      const now = typeof performance === 'undefined' ? Date.now() : performance.now()
      keepAliveUntilRef.current = now + BACKDROP_FOLLOW_MS
      scheduleFrame()
    },
    [paint, scheduleFrame],
  )

  useImperativeHandle(ref, () => ({ repaint }), [repaint])

  // Repaint when the landmark set changes (new comparison, filters, or layout mode).
  useEffect(() => {
    latestRef.current = { landmarks, getViewport, getNodes }
    repaint()
  }, [repaint, landmarks, getViewport, getNodes])

  // Container resizes change both the canvas resolution and the projection.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(() => repaint())
    observer.observe(canvas)

    return () => observer.disconnect()
  }, [repaint])

  // Stop the follow loop when the component unmounts.
  useEffect(
    () => () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
    },
    [],
  )

  return <canvas ref={canvasRef} className="graph-backdrop" aria-hidden="true" />
}

export default GraphBackdrop
