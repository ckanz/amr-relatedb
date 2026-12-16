import type { BackdropViewport } from '../pathogenBackdrop'
import type { BackdropLayer, BackdropPaintContext } from './pipeline'

/**
 * Distance between grid lines in world (layout) units. The spacing never changes with
 * zoom: the grid is printed on the map and pans and scales exactly like the graph.
 */
export const BACKDROP_GRID_SPACING = 200
/** Opacity of the grid lines at comfortable zoom levels. */
export const BACKDROP_GRID_OPACITY = 0.7
/**
 * On-screen line spacing (CSS px) below which the grid starts fading out. Zoomed far
 * out, lines would turn into a flat wash; fading keeps the density fixed instead of
 * switching to a coarser grid.
 */
export const BACKDROP_GRID_FADE_START_PX = 28
/** On-screen line spacing (CSS px) at which the grid has fully faded out. */
export const BACKDROP_GRID_FADE_END_PX = 12

/** Grid opacity for a zoom level: full at normal zooms, fading out when zoomed far out. */
export function backdropGridAlpha(cssZoom: number): number {
  if (!(cssZoom > 0) || !Number.isFinite(cssZoom)) {
    return 0
  }

  const screenSpacing = BACKDROP_GRID_SPACING * cssZoom
  const fade =
    (screenSpacing - BACKDROP_GRID_FADE_END_PX) /
    (BACKDROP_GRID_FADE_START_PX - BACKDROP_GRID_FADE_END_PX)

  return BACKDROP_GRID_OPACITY * Math.min(1, Math.max(0, fade))
}

/**
 * Screen positions (CSS px) of the vertical and horizontal grid lines inside the
 * viewport. Lines sit at fixed world multiples of {@link BACKDROP_GRID_SPACING}.
 */
export function backdropGridLines(viewport: BackdropViewport): { xs: number[]; ys: number[] } {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  if (!(cssZoom > 0) || !Number.isFinite(cssZoom)) {
    return { xs: [], ys: [] }
  }

  const project = (world: number, pan: number, size: number) => (world - pan) * cssZoom + size / 2
  const lines = (pan: number, size: number): number[] => {
    const firstWorld = pan - size / 2 / cssZoom
    const positions: number[] = []
    for (
      let world = Math.ceil(firstWorld / BACKDROP_GRID_SPACING) * BACKDROP_GRID_SPACING;
      project(world, pan, size) <= size;
      world += BACKDROP_GRID_SPACING
    ) {
      positions.push(project(world, pan, size))
    }
    return positions
  }

  return { xs: lines(viewport.panX, viewport.width), ys: lines(viewport.panY, viewport.height) }
}

function paintGrid({ ctx, viewport, gridInk }: BackdropPaintContext): void {
  const alpha = backdropGridAlpha(viewport.zoom / viewport.devicePixelRatio)
  if (alpha <= 0) {
    return
  }

  const { xs, ys } = backdropGridLines(viewport)
  // One CSS pixel wide at any zoom, snapped to the device pixel grid so lines stay
  // crisp: odd device widths are centred on half pixels, even widths on whole ones.
  const dpr = viewport.devicePixelRatio
  const deviceWidth = Math.max(1, Math.round(dpr))
  const offset = deviceWidth % 2 === 1 ? 0.5 : 0
  const snap = (position: number) => (Math.round(position * dpr) + offset) / dpr
  ctx.globalAlpha = alpha
  ctx.strokeStyle = gridInk
  ctx.lineWidth = deviceWidth / dpr
  ctx.beginPath()
  for (const x of xs) {
    ctx.moveTo(snap(x), 0)
    ctx.lineTo(snap(x), viewport.height)
  }
  for (const y of ys) {
    ctx.moveTo(0, snap(y))
    ctx.lineTo(viewport.width, snap(y))
  }
  ctx.stroke()
  ctx.globalAlpha = 1
}

/** Backdrop layer that paints the fixed-spacing world grid. */
export const gridLayer: BackdropLayer = {
  id: 'grid',
  paint: paintGrid,
}
