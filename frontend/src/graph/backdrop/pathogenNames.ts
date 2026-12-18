import {
  backdropFontSizeForPathogenCount,
  decorateBackdropLandmark,
  paintPathogenBackdrop,
  type BackdropLandmark,
  type BackdropLandmarkDecoration,
} from '../pathogenBackdrop'
import { fadedAlpha, labelCoverage, nodeOverlap, type LabelCircle } from './labelLegibility'
import {
  assignClusters,
  clusterExtent,
  placeNames,
  type BackdropLabelSize,
  type BackdropRelationship,
  type ClusterExtent,
  type ClusterNodePosition,
} from './namePlacement'
import type {
  BackdropLayer,
  BackdropName,
  BackdropNodeSnapshot,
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
 * Places every landmark's semantic label on the map in world coordinates from settled
 * node positions. Resistome title/subtitle and field-card layouts share one conservative
 * collision box, so radial placement and outward pushing account for the full plaque.
 * The result never depends on the viewport and stays fixed while the user pans and zooms.
 *
 * @param measure Text measurer `(name, fontSize) => width`, linear in `fontSize`.
 */
export function computeBackdropNames(
  landmarks: ReadonlyArray<BackdropLandmark>,
  nodes: ReadonlyMap<string, BackdropNodeSnapshot>,
  relationships: ReadonlyArray<BackdropRelationship>,
  measure: (name: string, fontSize: number) => number,
  fontSize: number = backdropFontSizeForPathogenCount(landmarks.length),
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
  const decorations = new Map<string, BackdropLandmarkDecoration>()
  const labelSizes = new Map<string, BackdropLabelSize>()
  for (const landmark of landmarks) {
    const live = nodes.get(landmark.id)
    const centre = live ?? { x: landmark.x, y: landmark.y }
    extents.set(landmark.id, clusterExtent(centre, members.get(landmark.id) ?? []))
    if (landmark.resistome?.hasResistomeData === true) {
      const decoration = decorateBackdropLandmark(landmark, measure, fontSize)
      decorations.set(landmark.id, decoration)
      labelSizes.set(landmark.id, {
        width: decoration.width,
        height: decoration.height,
        angularWidth: decoration.card.width,
      })
    }
  }

  const circles: LabelCircle[] = Array.from(nodes.values(), (node) => ({
    x: node.x,
    y: node.y,
    radius: node.radius,
  }))
  const unassignedNodes = Array.from(nodes.entries())
    .filter(([nodeId]) => !clusters.has(nodeId) && !extents.has(nodeId))
    .map(([, node]) => node)
  const landmarkById = new Map(landmarks.map((landmark) => [landmark.id, landmark]))

  return placeNames(landmarks, extents, measure, fontSize, labelSizes, unassignedNodes).map((placed) => {
    const landmark = landmarkById.get(placed.id)
    const text = landmark?.name ?? placed.id
    const box = {
      left: placed.x - placed.width / 2,
      right: placed.x + placed.width / 2,
      top: placed.y - placed.height / 2,
      bottom: placed.y + placed.height / 2,
    }
    // A large node covering much of the label and a small node sitting squarely on it
    // both count as "on top": fade by whichever measure is stronger.
    const coverage = Math.max(labelCoverage(box, circles), nodeOverlap(box, circles))
    return {
      id: placed.id,
      text,
      x: placed.x,
      y: placed.y,
      fontSize: placed.fontSize,
      alpha: fadedAlpha(coverage),
      landmark,
      decoration: decorations.get(placed.id),
      ampleAngularSpace: placed.ampleAngularSpace,
    }
  })
}

/**
 * Reuses a settled radial placement with the latest visible-subgraph metadata. Filter and
 * layer changes update only the measured decoration; pan and zoom never call this function.
 */
export function refreshBackdropNameDecoration(
  name: BackdropName,
  landmark: BackdropLandmark,
  measure: (text: string, fontSize: number) => number,
): BackdropName {
  return {
    ...name,
    text: landmark.name,
    landmark,
    decoration: landmark.resistome?.hasResistomeData === true
      ? decorateBackdropLandmark(landmark, measure, name.fontSize)
      : undefined,
  }
}

/** Backdrop layer that paints semantic-zoom pathogen names and Resistome Field Cards. */
export const pathogenNamesLayer: BackdropLayer = {
  id: 'pathogen-names',
  paint: paintPathogenBackdrop,
}
