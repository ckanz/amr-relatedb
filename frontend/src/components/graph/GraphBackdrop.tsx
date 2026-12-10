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
 * Zoomable-map backdrop behind the NVL canvas, built from ordered layers (a world-space
 * dot grid and cluster-aware pathogen names). Everything on the canvas moves and scales
 * exactly with pan and zoom.
 *
 * The canvas owning this component repaints imperatively through
 * {@link GraphBackdropHandle.repaint}; no repaint ever re-renders the tree. Repaint
 * scheduling (coalescing to one paint per animation frame and following viewport
 * animations) lives in the repaint scheduler owned by `GraphCanvas.tsx`.
 */
export function GraphBackdrop({ landmarks, getViewport, getNodes, ref }: GraphBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Ordered layer pipeline, created once; layers themselves are stateless.
  const layers = useMemo(() => createBackdropLayers(), [])
  // Latest props for imperative repaints, which run outside the render cycle.
  const latestRef = useRef({ landmarks, getViewport, getNodes })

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

  // A repaint paints exactly one frame. The repaint scheduler in `GraphCanvas.tsx`
  // owns frame orchestration: it coalesces requests and follows animations.
  const repaint = useCallback(
    (viewportOverride?: NvlViewportSnapshot) => {
      paint(viewportOverride)
    },
    [paint],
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

  return <canvas ref={canvasRef} className="graph-backdrop" aria-hidden="true" />
}

export default GraphBackdrop
