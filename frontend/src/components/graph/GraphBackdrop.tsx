import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import {
  BACKDROP_DEFAULT_INK,
  paintPathogenBackdrop,
  type BackdropLandmark,
} from '../../graph/pathogenBackdrop'

/** Live NVL viewport snapshot used while painting the mural. */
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
 * which case the mural is left untouched.
 */
export type NvlViewportReader = () => NvlViewportSnapshot | null

/** Imperative handle used by the graph canvas to repaint the mural. */
export interface GraphBackdropHandle {
  /**
   * Repaints the mural synchronously from the current NVL viewport, or from an explicit
   * viewport snapshot when NVL's own state has not committed yet (wheel zoom and pan
   * callbacks report the final pan/zoom before NVL applies it on the next frame).
   */
  repaint: (viewport?: NvlViewportSnapshot) => void
}

/** Props for the pathogen-name mural painted behind the NVL canvas. */
export interface GraphBackdropProps {
  /** Pinned pathogen landmarks whose names form the mural. */
  landmarks: ReadonlyArray<BackdropLandmark>
  /** Reads the live NVL zoom and pan. */
  getViewport: NvlViewportReader
  /** Imperative handle for repaints on pan, zoom, drag, and layout events. */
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
 * Zoomable-map backdrop behind the NVL canvas: large pathogen names painted next to
 * their pinned nodes, moving and scaling with pan and zoom. The canvas owning this
 * component repaints imperatively through {@link GraphBackdropHandle.repaint} whenever
 * NVL reports pan, zoom, drag, layout, or resize events, so mural updates never
 * re-render the React tree.
 */
export function GraphBackdrop({ landmarks, getViewport, ref }: GraphBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Latest props for imperative repaints, which run outside the render cycle.
  const latestRef = useRef({ landmarks, getViewport })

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

    paintPathogenBackdrop(context, latestRef.current.landmarks, {
      ...viewport,
      width,
      height,
      devicePixelRatio,
    }, resolveInk(canvas))
  }, [])

  useImperativeHandle(ref, () => ({ repaint: paint }), [paint])

  // Repaint when the landmark set changes (new comparison, filters, or layout mode).
  useEffect(() => {
    latestRef.current = { landmarks, getViewport }
    paint()
  }, [paint, landmarks, getViewport])

  // Container resizes change both the canvas resolution and the projection.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(() => paint())
    observer.observe(canvas)

    return () => observer.disconnect()
  }, [paint])

  return <canvas ref={canvasRef} className="graph-backdrop" aria-hidden="true" />
}

export default GraphBackdrop
