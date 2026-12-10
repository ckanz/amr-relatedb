import type { BackdropLandmark, BackdropViewport } from '../pathogenBackdrop'
import type { BackdropLabelSmoother } from './labelSmoothing'
import type { BackdropRelationship } from './namePlacement'
import { dotGridLayer } from './dotGrid'
import { pathogenNamesLayer } from './pathogenNames'

/**
 * A node observed by backdrop layers: its live NVL layout position and world radius
 * (`NVL.getNodePositions()` reports both). Radius falls back to
 * `BACKDROP_DEFAULT_NODE_WORLD_RADIUS` when the graph instance is not ready yet.
 */
export interface BackdropNodeSnapshot {
  /** Live layout-space x coordinate. */
  x: number
  /** Live layout-space y coordinate. */
  y: number
  /** NVL node radius in world (layout) units. */
  radius: number
}

/**
 * Reads the live NVL node positions and sizes for backdrop layers. Returns an empty map
 * while NVL is not initialized yet, in which case layers degrade gracefully (the dot
 * grid still paints, names fall back to pinned landmark positions).
 */
export type BackdropNodeReader = () => ReadonlyMap<string, BackdropNodeSnapshot>

/**
 * A screen-space rectangle in backdrop CSS pixels that labels must not cover: the
 * floating UI panels (graph key, minimap, toolbar) painted above the canvas.
 */
export interface BackdropObstacle {
  left: number
  right: number
  top: number
  bottom: number
}

/** Everything an ordered backdrop layer needs to paint one frame. */
export interface BackdropPaintContext {
  /** 2D context of the backdrop canvas, already scaled by the device pixel ratio. */
  ctx: CanvasRenderingContext2D
  /** Current NVL viewport and container size. */
  viewport: BackdropViewport
  /** Theme-aware mural ink color. */
  ink: string
  /**
   * Theme-aware dot grid ink, resolved from `--theme-color-neutral-border-weak` (the
   * token the old CSS dot pattern used) so the painted grid matches the theme borders.
   */
  gridInk: string
  /** Theme-aware canvas background color, used for label halos. */
  background: string
  /** Pinned pathogen landmarks whose names the names layer paints. */
  landmarks: ReadonlyArray<BackdropLandmark>
  /** Live positions and radii of every visible NVL node. */
  nodes: ReadonlyMap<string, BackdropNodeSnapshot>
  /** Visible relationships between the visible nodes (cluster membership input). */
  relationships: ReadonlyArray<BackdropRelationship>
  /**
   * Cluster assignment (member node id → landmark pathogen id), cached by the scene
   * reader and recomputed only when the visible graph or pin map changes.
   */
  clusters: ReadonlyMap<string, string>
  /** Per-frame label smoothing shared by painters (dead zone, easing, snapping). */
  smoother: BackdropLabelSmoother
  /** Floating UI panels (graph key, minimap, toolbar) labels must not slide under. */
  obstacles: ReadonlyArray<BackdropObstacle>
}

/**
 * One decorative layer of the graph backdrop (dot grid, pathogen names, and future
 * regions or artwork). Layers paint in registration order onto the shared canvas and
 * must reset any context state (alpha, fill style) they change.
 */
export interface BackdropLayer {
  /** Stable layer identifier, e.g. `'dot-grid'`. */
  id: string
  /** Paints the layer for one frame. The canvas is already cleared. */
  paint(context: BackdropPaintContext): void
}

/**
 * The ordered backdrop layer pipeline: the world-space dot grid first, then pathogen
 * names on top. Adding a future layer means appending it here — `GraphCanvas.tsx`
 * repaint wiring never changes.
 */
export function createBackdropLayers(): BackdropLayer[] {
  return [dotGridLayer, pathogenNamesLayer]
}

/**
 * Paints the ordered layers onto an already-cleared backdrop context. Layers run in
 * registration order, so later layers (names) draw over earlier ones (dots).
 *
 * A layer that throws is fatal: the exception propagates to the caller and later
 * layers are not painted for that frame. Layers are trusted in-repo code, so a
 * throw surfaces as a visible regression instead of being silently swallowed.
 */
export function paintBackdropLayers(
  layers: ReadonlyArray<BackdropLayer>,
  context: BackdropPaintContext,
): void {
  for (const layer of layers) {
    layer.paint(context)
  }
}

/**
 * Fallback node radius for overlap tests when NVL has not reported a size yet.
 * NVL's `size` is a radius, and `nvlStyling` gives priority pathogens size 38.
 */
export const BACKDROP_DEFAULT_NODE_WORLD_RADIUS = 38

/** Fallback canvas background for label halos when the theme color cannot be resolved. */
export const BACKDROP_DEFAULT_BACKGROUND = '#ffffff'

/** Fallback dot grid ink when the theme token cannot be resolved (e.g. in jsdom). */
export const BACKDROP_DEFAULT_GRID_INK = '#e2e3e5'

/**
 * Resolves the dot grid ink from the `--theme-color-neutral-border-weak` theme token
 * (the same token the retired CSS dot pattern used). Custom properties inherit, so
 * reading the computed style of the backdrop canvas picks up the token wherever the
 * theme class is applied. Falls back to {@link BACKDROP_DEFAULT_GRID_INK} when no
 * style engine is available or nothing declares the token.
 */
export function resolveBackdropGridInk(canvas: HTMLCanvasElement): string {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return BACKDROP_DEFAULT_GRID_INK
  }

  const declared = window
    .getComputedStyle(canvas)
    .getPropertyValue('--theme-color-neutral-border-weak')
    .trim()

  return declared !== '' ? declared : BACKDROP_DEFAULT_GRID_INK
}

/**
 * Resolves the canvas background color for label halos by walking up from the backdrop
 * canvas to the first ancestor with a non-transparent background (`.graph-canvas`).
 * Falls back to {@link BACKDROP_DEFAULT_BACKGROUND} when no style engine is available.
 */
export function resolveBackdropBackground(canvas: HTMLCanvasElement): string {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return BACKDROP_DEFAULT_BACKGROUND
  }

  let element: HTMLElement | null = canvas
  for (let depth = 0; element !== null && depth < 6; depth += 1) {
    const declared = window.getComputedStyle(element).backgroundColor
    if (declared !== '' && declared !== 'transparent' && declared !== 'rgba(0, 0, 0, 0)') {
      return declared
    }
    element = element.parentElement
  }

  return BACKDROP_DEFAULT_BACKGROUND
}
