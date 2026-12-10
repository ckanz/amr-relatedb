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
/** Dot radius in CSS pixels, held constant across zoom levels like the old CSS dots. */
export const BACKDROP_GRID_DOT_RADIUS_PX = 1
/**
 * Width of each cross-fade zone at the edges of the adaptive band, as a fraction of
 * the band. Inside a zone the current level and the adjacent one are painted with
 * complementary alphas (each between 0.5 and 1) so switching density never pops.
 */
export const BACKDROP_GRID_FADE_FRACTION = 0.25
/** Safety cap on painted dots per frame across all levels, bounding the worst case. */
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

/** One density level of the adaptive grid for the current zoom. */
export interface BackdropGridLevel {
  /** World-space lattice spacing in layout units (a power-of-two multiple of the base). */
  spacingWorld: number
  /** Paint alpha for this level; levels inside a cross-fade zone are complementary. */
  alpha: number
}

/**
 * Density levels to paint for the current CSS zoom, with cross-fade alphas.
 *
 * The primary level's on-screen spacing sits in
 * `[MIN, 2 * MIN)`; call its position in that band `u`. Near a band edge (within
 * {@link BACKDROP_GRID_FADE_FRACTION} of `u = 1` or `u = 2`) the grid is about to
 * switch to the adjacent power-of-two level, so both levels are returned with
 * complementary alphas that meet at 0.5/0.5 exactly on the threshold — the handoff is
 * continuous from both sides, so zooming through a density change cross-fades instead
 * of popping. Mid-band a single full-strength level is returned.
 */
export function backdropGridLevels(cssZoom: number): BackdropGridLevel[] {
  if (!(cssZoom > 0) || !Number.isFinite(cssZoom)) {
    return [{ spacingWorld: BACKDROP_GRID_BASE_SPACING, alpha: 1 }]
  }

  const spacingWorld = backdropGridSpacingWorld(cssZoom)
  const bandPosition = (spacingWorld * cssZoom) / BACKDROP_GRID_MIN_SCREEN_SPACING // in [1, 2)
  const fade = BACKDROP_GRID_FADE_FRACTION
  if (bandPosition < 1 + fade) {
    // Approaching the zoom-out threshold: the fine level hands off to the coarser one.
    const alpha = 0.5 + 0.5 * ((bandPosition - 1) / fade)
    return [
      { spacingWorld, alpha },
      { spacingWorld: spacingWorld * 2, alpha: 1 - alpha },
    ]
  }
  if (bandPosition > 2 - fade) {
    // Approaching the zoom-in threshold: the coarse level hands off to the finer one.
    const alpha = 0.5 + 0.5 * ((2 - bandPosition) / fade)
    return [
      { spacingWorld, alpha },
      { spacingWorld: spacingWorld / 2, alpha: 1 - alpha },
    ]
  }

  return [{ spacingWorld, alpha: 1 }]
}

/**
 * Screen-space positions of every world grid dot inside the viewport. The grid is
 * anchored to world coordinates: it pans and zooms exactly with the graph. Iteration
 * stops once `maxDots` dots have been collected, so a degenerate spacing can never
 * hang the painter.
 */
export function backdropGridDots(
  spacingWorld: number,
  viewport: BackdropViewport,
  maxDots: number = BACKDROP_GRID_MAX_DOTS,
): Array<{ x: number; y: number }> {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  if (
    !(cssZoom > 0) ||
    !Number.isFinite(cssZoom) ||
    !(spacingWorld > 0) ||
    !(maxDots > 0)
  ) {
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
      if (dots.length >= maxDots) {
        return dots
      }
    }
  }

  return dots
}

/** One grid level with the dots collected for it during a paint. */
interface PaintedLevel {
  level: BackdropGridLevel
  dots: Array<{ x: number; y: number }>
}

/**
 * Paints the world-space dot grid: dots at world grid intersections, in the theme's
 * border-weak ink. Inside a cross-fade zone both density levels are painted with
 * complementary alphas; the shared dot budget is allocated to the dominant level
 * first so a screen-filling fine level cannot starve the level fading in.
 */
function paintDotGrid(context: BackdropPaintContext): void {
  const { ctx, viewport, gridInk } = context
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  const painted: PaintedLevel[] = backdropGridLevels(cssZoom)
    .filter((level) => level.alpha > 0)
    .map((level) => ({ level, dots: [] as Array<{ x: number; y: number }> }))

  let budget = BACKDROP_GRID_MAX_DOTS
  for (const entry of [...painted].sort((a, b) => b.level.alpha - a.level.alpha)) {
    entry.dots = backdropGridDots(entry.level.spacingWorld, viewport, budget)
    budget -= entry.dots.length
  }

  for (const { level, dots } of painted) {
    if (dots.length === 0) {
      continue
    }

    ctx.globalAlpha = level.alpha
    ctx.fillStyle = gridInk
    ctx.beginPath()
    for (const dot of dots) {
      ctx.moveTo(dot.x + BACKDROP_GRID_DOT_RADIUS_PX, dot.y)
      ctx.arc(dot.x, dot.y, BACKDROP_GRID_DOT_RADIUS_PX, 0, 2 * Math.PI)
    }
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

/** Backdrop layer that paints the panning, zooming world-space dot grid. */
export const dotGridLayer: BackdropLayer = {
  id: 'dot-grid',
  paint: paintDotGrid,
}
