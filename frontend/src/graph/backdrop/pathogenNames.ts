import {
  BACKDROP_INK_OPACITY,
  BACKDROP_MIN_FONT_PX,
  backdropFontSizePx,
  backdropInkAlpha,
  estimateLabelWidth,
} from '../pathogenBackdrop'
import { fitBackdropLabels } from './namePlacement'
import type { BackdropLayer, BackdropPaintContext } from './pipeline'

/** Halo stroke width as a fraction of the font size. */
export const BACKDROP_HALO_WIDTH_RATIO = 0.28
/** Minimum halo stroke width in CSS pixels, keeping thin text readable. */
export const BACKDROP_MIN_HALO_WIDTH_PX = 2

/**
 * Paints the pathogen-name layer: each pinned pathogen's name is drawn at its
 * cluster-aware position with a background-coloured halo (so text stays readable over
 * the dot grid and relationship lines) and fades when a node still overlaps it.
 */
function paintPathogenNames(context: BackdropPaintContext): void {
  const { ctx, viewport, ink, background, landmarks, nodes } = context
  const alpha = backdropInkAlpha(viewport)
  if (landmarks.length === 0 || alpha <= 0) {
    return
  }

  // Measure real glyph widths when the context supports it; jsdom and minimal fakes
  // fall back to the stable glyph-count estimate.
  const measureWidth = (name: string, size: number): number => {
    if (typeof ctx.measureText === 'function') {
      ctx.font = `600 ${size}px sans-serif`
      const measured = ctx.measureText(name).width
      if (Number.isFinite(measured) && measured > 0) {
        return measured
      }
    }
    return estimateLabelWidth(name, size)
  }

  const viewportFontSize = backdropFontSizePx(viewport)
  const { fontSize, labels } = fitBackdropLabels(
    { landmarks, viewport, nodes, fontSize: viewportFontSize, measureWidth },
    BACKDROP_MIN_FONT_PX,
  )

  ctx.font = `600 ${fontSize}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = background
  ctx.lineWidth = Math.max(BACKDROP_MIN_HALO_WIDTH_PX, fontSize * BACKDROP_HALO_WIDTH_RATIO)
  for (const label of labels) {
    ctx.globalAlpha = alpha * BACKDROP_INK_OPACITY * label.alpha
    ctx.strokeText(label.name, label.centerX, label.centerY)
    ctx.fillStyle = ink
    ctx.fillText(label.name, label.centerX, label.centerY)
  }
  ctx.globalAlpha = 1
}

/** Backdrop layer that paints the haloed, cluster-aware pathogen names. */
export const pathogenNamesLayer: BackdropLayer = {
  id: 'pathogen-names',
  paint: paintPathogenNames,
}
