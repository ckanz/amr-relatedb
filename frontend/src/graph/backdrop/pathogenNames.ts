import {
  BACKDROP_INK_OPACITY,
  backdropInkAlpha,
  estimateLabelWidth,
} from '../pathogenBackdrop'
import {
  clusterExtent,
  placeNames,
  type ClusterExtent,
  type ClusterNodePosition,
} from './namePlacement'
import type { BackdropLayer, BackdropPaintContext } from './pipeline'

/** Halo stroke width as a fraction of the font size. */
export const BACKDROP_HALO_WIDTH_RATIO = 0.28
/** Minimum halo stroke width in CSS pixels, keeping thin text readable. */
export const BACKDROP_MIN_HALO_WIDTH_PX = 2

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

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const placed of names) {
    const text = nameById.get(placed.id)
    if (text === undefined) {
      continue
    }
    const { x, y } = smoother.place(placed.id, placed.x, placed.y)
    ctx.font = `600 ${placed.fontSize}px sans-serif`
    ctx.strokeStyle = background
    ctx.lineWidth = Math.max(
      BACKDROP_MIN_HALO_WIDTH_PX,
      placed.fontSize * BACKDROP_HALO_WIDTH_RATIO,
    )
    ctx.globalAlpha = alpha * BACKDROP_INK_OPACITY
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
