import {
  BACKDROP_INK_OPACITY,
  BACKDROP_LABEL_HEIGHT_RATIO,
  backdropInkAlpha,
  estimateLabelWidth,
  layoutToClientPosition,
} from '../pathogenBackdrop'
import { fadedAlpha, labelCoverage, nodeOverlap, type LabelCircle } from './labelLegibility'
import {
  clusterExtent,
  placeNames,
  type ClusterExtent,
  type ClusterNodePosition,
} from './namePlacement'
import type { BackdropLayer, BackdropPaintContext } from './pipeline'

/** Halo stroke width as a fraction of the font size. */
export const BACKDROP_HALO_WIDTH_RATIO = 0.18
/** Minimum halo stroke width in CSS pixels, keeping thin text readable. */
export const BACKDROP_MIN_HALO_WIDTH_PX = 3

/**
 * Halo stroke width for one label: the font size scaled by
 * {@link BACKDROP_HALO_WIDTH_RATIO}, floored at
 * {@link BACKDROP_MIN_HALO_WIDTH_PX}. The halo is deliberately modest — the
 * backdrop sits below the NVL canvas, so it hides the dot grid under the glyphs
 * without eating too much of the graph around them.
 */
export function haloWidthForFontSize(fontSize: number): number {
  return Math.max(BACKDROP_MIN_HALO_WIDTH_PX, fontSize * BACKDROP_HALO_WIDTH_RATIO)
}

/**
 * Builds each pinned pathogen's cluster extent for this paint from the cached cluster
 * assignment and the live node positions (which move every layout step). A landmark
 * without live positions yet — NVL not initialized — falls back to its pinned position
 * with an empty cluster, which `placeNames` places radially around the node.
 */
function clusterExtents(
  context: Pick<BackdropPaintContext, 'landmarks' | 'nodes' | 'clusters'>,
): Map<string, ClusterExtent> {
  const members = new Map<string, ClusterNodePosition[]>()
  for (const [nodeId, landmarkId] of context.clusters) {
    const node = context.nodes.get(nodeId)
    if (node === undefined) {
      continue
    }
    const list = members.get(landmarkId)
    if (list === undefined) {
      members.set(landmarkId, [{ x: node.x, y: node.y, radius: node.radius }])
    } else {
      list.push({ x: node.x, y: node.y, radius: node.radius })
    }
  }

  const extents = new Map<string, ClusterExtent>()
  for (const landmark of context.landmarks) {
    const live = context.nodes.get(landmark.id)
    const centre = live === undefined ? { x: landmark.x, y: landmark.y } : { x: live.x, y: live.y }
    extents.set(landmark.id, clusterExtent(centre, members.get(landmark.id) ?? []))
  }

  return extents
}

/**
 * Paints the pathogen-name layer: each pinned pathogen's name is drawn just outside
 * its own cluster (so genes, drug classes, and mechanisms never cover it) with a
 * background-coloured halo keeping the text readable over the dot grid and
 * relationship lines. Label positions are smoothed per frame so a settling layout
 * glides instead of jittering; the first paint after a graph change snaps.
 * When a node still sits on a name at its best position — placement is capped, and
 * a moving layout can drag nodes across labels — the name fades proportionally to
 * how much of it is covered (never below a readable floor), eased over ~150 ms so
 * the fade glides instead of flickering.
 */
function paintPathogenNames(context: BackdropPaintContext): void {
  const { ctx, viewport, ink, background, landmarks, smoother } = context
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

  const names = placeNames(
    landmarks,
    clusterExtents(context),
    viewport,
    measureWidth,
    context.obstacles,
  )
  const nameById = new Map(landmarks.map((landmark) => [landmark.id, landmark.name]))

  // Live node circles in CSS pixels, projected from the scene's current positions:
  // the overlap fade must follow where nodes actually are this frame.
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  const circles: LabelCircle[] = []
  for (const node of context.nodes.values()) {
    const centre = layoutToClientPosition(node.x, node.y, viewport)
    circles.push({ x: centre.x, y: centre.y, radius: node.radius * cssZoom })
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const placed of names) {
    const text = nameById.get(placed.id)
    if (text === undefined) {
      continue
    }
    const { x, y } = smoother.place(placed.id, placed.x, placed.y)
    const width = measureWidth(text, placed.fontSize)
    const height = placed.fontSize * BACKDROP_LABEL_HEIGHT_RATIO
    const box = {
      left: x - width / 2,
      right: x + width / 2,
      top: y - height / 2,
      bottom: y + height / 2,
    }
    // A large node covering much of the name and a small node sitting squarely on
    // it both count as "on top": fade by whichever measure is stronger.
    const coverage = Math.max(labelCoverage(box, circles), nodeOverlap(box, circles))
    const faded = smoother.alpha(placed.id, fadedAlpha(coverage))
    ctx.font = `600 ${placed.fontSize}px sans-serif`
    ctx.strokeStyle = background
    ctx.lineWidth = haloWidthForFontSize(placed.fontSize)
    ctx.globalAlpha = alpha * BACKDROP_INK_OPACITY * faded
    ctx.strokeText(text, x, y)
    ctx.fillStyle = ink
    ctx.fillText(text, x, y)
  }
  ctx.globalAlpha = 1
}

/** Backdrop layer that paints the haloed, cluster-aware pathogen names. */
export const pathogenNamesLayer: BackdropLayer = {
  id: 'pathogen-names',
  paint: paintPathogenNames,
}
