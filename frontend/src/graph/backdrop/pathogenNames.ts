import {
  BACKDROP_INK_OPACITY,
  BACKDROP_WORLD_FONT_SIZE,
  backdropInkAlpha,
  layoutToClientPosition,
  type BackdropLandmark,
} from '../pathogenBackdrop'
import { fadedAlpha, labelCoverage, nodeOverlap, type LabelCircle } from './labelLegibility'
import {
  assignClusters,
  clusterExtent,
  labelBox,
  placeNames,
  type BackdropRelationship,
  type ClusterExtent,
  type ClusterNodePosition,
} from './namePlacement'
import type {
  BackdropLayer,
  BackdropName,
  BackdropNodeSnapshot,
  BackdropPaintContext,
} from './pipeline'

/** Halo stroke width as a fraction of the font size. */
export const BACKDROP_HALO_WIDTH_RATIO = 0.18
/** Minimum halo stroke width in CSS pixels, keeping thin text readable. */
export const BACKDROP_MIN_HALO_WIDTH_PX = 3
/** Names smaller than this on screen (CSS px) are skipped: they would be unreadable. */
export const BACKDROP_MIN_VISIBLE_FONT_PX = 4

/**
 * Halo stroke width for one label: the font size scaled by
 * {@link BACKDROP_HALO_WIDTH_RATIO}, floored at {@link BACKDROP_MIN_HALO_WIDTH_PX}.
 */
export function haloWidthForFontSize(fontSize: number): number {
  return Math.max(BACKDROP_MIN_HALO_WIDTH_PX, fontSize * BACKDROP_HALO_WIDTH_RATIO)
}

/** CSS font for a pathogen name at a given pixel size. */
export function backdropNameFont(fontSize: number): string {
  return `600 ${fontSize}px sans-serif`
}

/**
 * Places every landmark's name on the map, in world coordinates, from the settled node
 * positions: nodes are assigned to their pathogen's cluster, each name goes just
 * outside its cluster, and a name that still has nodes on it gets a lower, fixed
 * legibility alpha. Run once when the layout settles; the result never depends on the
 * viewport, so names stay put while the user pans and zooms.
 *
 * @param measure Text measurer `(name, fontSize) => width`, linear in `fontSize`.
 */
export function computeBackdropNames(
  landmarks: ReadonlyArray<BackdropLandmark>,
  nodes: ReadonlyMap<string, BackdropNodeSnapshot>,
  relationships: ReadonlyArray<BackdropRelationship>,
  measure: (name: string, fontSize: number) => number,
  fontSize: number = BACKDROP_WORLD_FONT_SIZE,
): BackdropName[] {
  const clusters = assignClusters(landmarks, nodes, relationships)
  const members = new Map<string, ClusterNodePosition[]>()
  for (const [nodeId, landmarkId] of clusters) {
    const node = nodes.get(nodeId)
    if (node === undefined) {
      continue
    }
    const list = members.get(landmarkId) ?? []
    list.push(node)
    members.set(landmarkId, list)
  }

  const extents = new Map<string, ClusterExtent>()
  for (const landmark of landmarks) {
    const live = nodes.get(landmark.id)
    const centre = live ?? { x: landmark.x, y: landmark.y }
    extents.set(landmark.id, clusterExtent(centre, members.get(landmark.id) ?? []))
  }

  const circles: LabelCircle[] = Array.from(nodes.values(), (node) => ({
    x: node.x,
    y: node.y,
    radius: node.radius,
  }))
  const textById = new Map(landmarks.map((landmark) => [landmark.id, landmark.name]))

  return placeNames(landmarks, extents, measure, fontSize).map((placed) => {
    const text = textById.get(placed.id) ?? placed.id
    const box = labelBox(placed.x, placed.y, measure(text, placed.fontSize), placed.fontSize)
    // A large node covering much of the name and a small node sitting squarely on it
    // both count as "on top": fade by whichever measure is stronger.
    const coverage = Math.max(labelCoverage(box, circles), nodeOverlap(box, circles))
    return { id: placed.id, text, x: placed.x, y: placed.y, fontSize: placed.fontSize, alpha: fadedAlpha(coverage) }
  })
}

/**
 * Paints the placed pathogen names like text printed on a map: each name is projected
 * with the current viewport and scales exactly with zoom, with a background-coloured
 * halo keeping it readable over the grid and relationship lines. Names fade out when
 * zoomed far out and are skipped once too small to read.
 */
function paintPathogenNames({
  ctx,
  viewport,
  ink,
  background,
  names,
  namesOpacity,
}: BackdropPaintContext): void {
  const alpha = backdropInkAlpha(viewport) * BACKDROP_INK_OPACITY * namesOpacity
  if (names.length === 0 || alpha <= 0) {
    return
  }

  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const name of names) {
    const fontSize = name.fontSize * cssZoom
    if (fontSize < BACKDROP_MIN_VISIBLE_FONT_PX) {
      continue
    }
    const { x, y } = layoutToClientPosition(name.x, name.y, viewport)
    ctx.font = backdropNameFont(fontSize)
    ctx.globalAlpha = alpha * name.alpha
    ctx.strokeStyle = background
    ctx.lineWidth = haloWidthForFontSize(fontSize)
    ctx.strokeText(name.text, x, y)
    ctx.fillStyle = ink
    ctx.fillText(name.text, x, y)
  }
  ctx.globalAlpha = 1
}

/** Backdrop layer that paints the haloed pathogen names. */
export const pathogenNamesLayer: BackdropLayer = {
  id: 'pathogen-names',
  paint: paintPathogenNames,
}
