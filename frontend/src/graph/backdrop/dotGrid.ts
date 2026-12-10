import type { BackdropViewport } from '../pathogenBackdrop'
import type { BackdropLayer, BackdropPaintContext } from './pipeline'

/** Base grid spacing in world (layout) units at a CSS zoom of 1. */
export const BACKDROP_GRID_BASE_SPACING = 120
/**
 * Smallest on-screen gap between dots, in CSS pixels. The world spacing doubles while
 * zooming out (and halves while zooming in) to keep the gap inside
 * `[BACKDROP_GRID_MIN_SCREEN_SPACING, 2 * BACKDROP_GRID_MIN_SCREEN_SPACING)`,
 * like an adaptive map graticule.
 */
export const BACKDROP_GRID_MIN_SCREEN_SPACING = 28
/** Dot radius in CSS pixels. */
export const BACKDROP_GRID_DOT_RADIUS_PX = 1
/** Grid ink opacity applied on top of the theme color. */
export const BACKDROP_GRID_OPACITY = 0.35
/** Safety cap on painted dots per frame, keeping the worst case bounded. */
export const BACKDROP_GRID_MAX_DOTS = 6000

/**
 * World-space grid spacing for the current CSS zoom: a power-of-two multiple of
 * {@link BACKDROP_GRID_BASE_SPACING} chosen so the on-screen gap stays within the
 * adaptive window. Because the spacing is always a power-of-two multiple, the grid is
 * anchored to world coordinates and zooming steps between densities without the dots
 * ever swimming. A non-positive zoom falls back to the base spacing.
 */
export function backdropGridSpacingWorld(cssZoom: number): number {
  if (!(cssZoom > 0) || !Number.isFinite(cssZoom)) {
    return BACKDROP_GRID_BASE_SPACING
  }

  let screenSpacing = BACKDROP_GRID_BASE_SPACING * cssZoom
  while (screenSpacing < BACKDROP_GRID_MIN_SCREEN_SPACING) {
    screenSpacing *= 2
  }
  while (screenSpacing >= BACKDROP_GRID_MIN_SCREEN_SPACING * 2) {
    screenSpacing /= 2
  }

  return screenSpacing / cssZoom
}

/**
 * Screen-space positions of every world grid dot inside the viewport. The grid is
 * anchored to world coordinates: it pans and zooms exactly with the graph.
 */
export function backdropGridDots(
  spacingWorld: number,
  viewport: BackdropViewport,
): Array<{ x: number; y: number }> {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  if (!(cssZoom > 0) || !Number.isFinite(cssZoom) || !(spacingWorld > 0)) {
    return []
  }

  const leftWorld = viewport.panX - viewport.width / 2 / cssZoom
  const topWorld = viewport.panY - viewport.height / 2 / cssZoom
  const startX = Math.ceil(leftWorld / spacingWorld) * spacingWorld
  const startY = Math.ceil(topWorld / spacingWorld) * spacingWorld
  const radius = BACKDROP_GRID_DOT_RADIUS_PX
  const dots: Array<{ x: number; y: number }> = []
  for (let worldX = startX; ; worldX += spacingWorld) {
    const screenX = (worldX - viewport.panX) * cssZoom + viewport.width / 2
    if (screenX - radius > viewport.width) {
      break
    }
    if (screenX + radius < 0) {
      continue
    }
    for (let worldY = startY; ; worldY += spacingWorld) {
      const screenY = (worldY - viewport.panY) * cssZoom + viewport.height / 2
      if (screenY - radius > viewport.height) {
        break
      }
      if (screenY + radius < 0) {
        continue
      }
      dots.push({ x: screenX, y: screenY })
      if (dots.length >= BACKDROP_GRID_MAX_DOTS) {
        return dots
      }
    }
  }

  return dots
}

/** Paints the world-space dot grid: dots at world grid intersections, in theme ink. */
function paintDotGrid(context: BackdropPaintContext): void {
  const { ctx, viewport, ink } = context
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  const spacing = backdropGridSpacingWorld(cssZoom)
  const dots = backdropGridDots(spacing, viewport)

  ctx.globalAlpha = BACKDROP_GRID_OPACITY
  ctx.fillStyle = ink
  ctx.beginPath()
  for (const dot of dots) {
    ctx.moveTo(dot.x + BACKDROP_GRID_DOT_RADIUS_PX, dot.y)
    ctx.arc(dot.x, dot.y, BACKDROP_GRID_DOT_RADIUS_PX, 0, 2 * Math.PI)
  }
  ctx.fill()
  ctx.globalAlpha = 1
}

/** Backdrop layer that paints the panning, zooming world-space dot grid. */
export const dotGridLayer: BackdropLayer = {
  id: 'dot-grid',
  paint: paintDotGrid,
}
