import type { GraphNode } from '../types/amr'
import type { PinPosition } from './pathogenAnchors'

/** Mural landmark: a pinned pathogen whose name is painted on the canvas backdrop. */
export interface BackdropLandmark {
  /** Node id of the pinned pathogen. */
  id: string
  /** Name painted on the backdrop; falls back to the node id when no name exists. */
  name: string
  /** Pinned layout-space x coordinate. */
  x: number
  /** Pinned layout-space y coordinate. */
  y: number
}

/** Viewport snapshot used to project layout space onto backdrop CSS pixels. */
export interface BackdropViewport {
  /** NVL zoom from `NVL.getScale()` (device-pixel scale). */
  zoom: number
  /** Layout-space x coordinate shown at the container center (`NVL.getPan().x`). */
  panX: number
  /** Layout-space y coordinate shown at the container center (`NVL.getPan().y`). */
  panY: number
  /** Backdrop width in CSS pixels. */
  width: number
  /** Backdrop height in CSS pixels. */
  height: number
  /** Device pixel ratio that converts NVL's device-pixel zoom into CSS pixels. */
  devicePixelRatio: number
}

/** Mural font size in layout units, so names scale with the graph like map labels. */
export const BACKDROP_WORLD_FONT_SIZE = 64
/** Smallest mural font size in CSS pixels, keeping names readable when zoomed out. */
export const BACKDROP_MIN_FONT_PX = 12
/** Largest mural font size in CSS pixels, so deep zooms stay tasteful. */
export const BACKDROP_MAX_FONT_PX = 200
/** Pinned pathogen radius in layout units, used to offset names clear of the node. */
export const BACKDROP_NODE_WORLD_RADIUS = 20
/** Extra clearance between a node edge and its mural name, in CSS pixels. */
export const BACKDROP_LABEL_GAP_PX = 10
/** Mural ink opacity applied on top of the theme color. */
export const BACKDROP_INK_OPACITY = 0.55
/** Fallback mural ink when no theme color can be resolved. */
export const BACKDROP_DEFAULT_INK = '#78828c'
/** CSS zoom below which names start fading, keeping far-out overviews clean. */
export const BACKDROP_FADE_START_ZOOM = 0.12
/** CSS zoom at which names are fully faded out. */
export const BACKDROP_FADE_END_ZOOM = 0.05

/**
 * Collects mural landmarks for every pinned pathogen: the node must be visible and
 * carry a pin position, and the painted name is the node's `name` property (or its id).
 * The output keeps the pin map's deterministic order.
 */
export function collectBackdropLandmarks(
  nodes: ReadonlyMap<string, GraphNode>,
  pinMap: ReadonlyMap<string, PinPosition>,
): BackdropLandmark[] {
  const landmarks: BackdropLandmark[] = []
  for (const [id, position] of pinMap) {
    const node = nodes.get(id)
    if (node === undefined) {
      continue
    }

    landmarks.push({
      id,
      name: typeof node.properties.name === 'string' ? node.properties.name : node.id,
      x: position.x,
      y: position.y,
    })
  }

  return landmarks
}

/**
 * Projects a layout-space point onto backdrop CSS pixels using NVL's documented
 * layout-to-screen formula: `client = ((x, y) - pan) * zoom / devicePixelRatio + size / 2`.
 */
export function layoutToClientPosition(
  x: number,
  y: number,
  viewport: BackdropViewport,
): { x: number; y: number } {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio

  return {
    x: (x - viewport.panX) * cssZoom + viewport.width / 2,
    y: (y - viewport.panY) * cssZoom + viewport.height / 2,
  }
}

/**
 * Mural font size for the current viewport: world units scaled by the CSS zoom and
 * clamped so names stay readable when zoomed out and restrained when zoomed in.
 */
export function backdropFontSizePx(viewport: BackdropViewport): number {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio

  return Math.min(
    BACKDROP_MAX_FONT_PX,
    Math.max(BACKDROP_MIN_FONT_PX, BACKDROP_WORLD_FONT_SIZE * cssZoom),
  )
}

/**
 * Mural ink opacity for the current viewport: names fade out between
 * `BACKDROP_FADE_START_ZOOM` and `BACKDROP_FADE_END_ZOOM` CSS zoom so a far-out
 * overview of a large comparison stays clean.
 */
export function backdropInkAlpha(viewport: BackdropViewport): number {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio

  return Math.min(
    1,
    Math.max(
      0,
      (cssZoom - BACKDROP_FADE_END_ZOOM) / (BACKDROP_FADE_START_ZOOM - BACKDROP_FADE_END_ZOOM),
    ),
  )
}

/**
 * Paints the pathogen mural: each landmark's name is drawn on the backdrop next to its
 * pinned node, offset outward from the ring center so it never covers the connected
 * subgraph (a lone pathogen at the center gets its name underneath). Font size and
 * position track pan and zoom, so the mural moves and scales like a map backdrop.
 * The context is reset and cleared first, making the call idempotent.
 */
export function paintPathogenBackdrop(
  ctx: CanvasRenderingContext2D,
  landmarks: ReadonlyArray<BackdropLandmark>,
  viewport: BackdropViewport,
  ink: string = BACKDROP_DEFAULT_INK,
): void {
  ctx.setTransform(viewport.devicePixelRatio, 0, 0, viewport.devicePixelRatio, 0, 0)
  ctx.clearRect(0, 0, viewport.width, viewport.height)
  if (landmarks.length === 0) {
    return
  }

  const alpha = backdropInkAlpha(viewport)
  if (alpha <= 0) {
    return
  }

  const fontSize = backdropFontSizePx(viewport)
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  ctx.font = `600 ${fontSize}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = ink
  ctx.globalAlpha = alpha * BACKDROP_INK_OPACITY

  const offset = BACKDROP_LABEL_GAP_PX + BACKDROP_NODE_WORLD_RADIUS * cssZoom + fontSize / 2
  for (const landmark of landmarks) {
    const position = layoutToClientPosition(landmark.x, landmark.y, viewport)
    const distance = Math.hypot(landmark.x, landmark.y)
    // Direction from the ring center outward; a landmark at the exact center has no
    // direction, so its name is placed below the node instead.
    const dirX = distance === 0 ? 0 : landmark.x / distance
    const dirY = distance === 0 ? 1 : landmark.y / distance

    ctx.fillText(landmark.name, position.x + dirX * offset, position.y + dirY * offset)
  }

  ctx.globalAlpha = 1
}
