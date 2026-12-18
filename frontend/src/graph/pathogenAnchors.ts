import { compareIds, compareNames } from '../db/sorting'
import type { GraphNode } from '../types/amr'

const MIN_RING_RADIUS = 380
// Keep the area available per node roughly constant so the ring always encloses the
// connected subgraph: radius grows with the square root of the total node count.
const RING_RADIUS_PER_SQRT_NODE = 100
// Minimum chord between adjacent pathogens on the ring, in layout units. Comparing many
// pathogens must not squeeze their anchors (or their backdrop names) together, so the
// radius also grows with the number of pathogens on the ring.
const MIN_PATHOGEN_ARC_SPACING = 480

/** Fixed layout coordinates for a pinned node. */
export interface PinPosition {
  x: number
  y: number
}

/**
 * Ring radius for the pinned pathogens: the larger of the node-count radius and the
 * radius needed to keep adjacent pathogens at least `MIN_PATHOGEN_ARC_SPACING` apart.
 * Two pathogens use the diameter as their separation, so their poles stay at the
 * node-count radius until the graph itself grows wider.
 */
export function pathogenRingRadius(nodeCount: number, pathogenCount: number): number {
  const nodeRadius = Math.max(MIN_RING_RADIUS, Math.sqrt(nodeCount) * RING_RADIUS_PER_SQRT_NODE)
  if (pathogenCount < 2) {
    return nodeRadius
  }

  const spacingRadius = MIN_PATHOGEN_ARC_SPACING / (2 * Math.sin(Math.PI / pathogenCount))
  return Math.max(nodeRadius, spacingRadius)
}

/**
 * Computes deterministic pinned anchors for every `:Pathogen` node: one at the origin,
 * two at horizontal poles, and three or more evenly spaced on a circle starting at the
 * top. Pathogens are ordered by name then ID so positions are stable, and there is no
 * cap on how many can be pinned at once. The ring radius grows with both the square root
 * of the total node count and the number of pathogens, keeping pathogen anchors on the
 * outside while the connected nodes settle inside and adjacent names have room. Two
 * pathogens use the same dynamic offset on horizontal poles so heavily connected pairs
 * separate cleanly. Returns an empty map when disabled or when no pathogens exist.
 *
 * @param totalNodeCount Graph node count used for the ring radius. Defaults to `nodes.length`;
 *   pass the full loaded graph size so toggling layers never moves the pinned anchors.
 */
export function computePathogenPinMap(
  nodes: ReadonlyArray<GraphNode>,
  enabled: boolean,
  totalNodeCount: number = nodes.length,
): ReadonlyMap<string, PinPosition> {
  const pathogens = nodes
    .filter((node) => node.label === 'Pathogen')
    .sort((a, b) => {
      const aName = typeof a.properties.name === 'string' ? a.properties.name : a.id
      const bName = typeof b.properties.name === 'string' ? b.properties.name : b.id
      return compareNames(aName, bName) || compareIds(a.id, b.id)
    })
  const pinMap = new Map<string, PinPosition>()

  if (!enabled || pathogens.length === 0) {
    return pinMap
  }

  if (pathogens.length === 1) {
    pinMap.set(pathogens[0].id, { x: 0, y: 0 })
  } else if (pathogens.length === 2) {
    const offset = pathogenRingRadius(totalNodeCount, pathogens.length)
    pinMap.set(pathogens[0].id, { x: -offset, y: 0 })
    pinMap.set(pathogens[1].id, { x: offset, y: 0 })
  } else {
    const radius = pathogenRingRadius(totalNodeCount, pathogens.length)
    pathogens.forEach((pathogen, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / pathogens.length
      pinMap.set(pathogen.id, {
        x: radius * Math.cos(angle),
        y: radius * Math.sin(angle),
      })
    })
  }

  return pinMap
}
