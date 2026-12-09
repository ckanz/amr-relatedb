import { compareIds, compareNames } from '../db/sorting'
import type { GraphNode } from '../types/amr'

const MIN_RING_RADIUS = 380
// Keep the area available per node roughly constant so the ring always encloses the
// connected subgraph: radius grows with the square root of the total node count.
const RING_RADIUS_PER_SQRT_NODE = 100

/** Fixed layout coordinates for a pinned node. */
export interface PinPosition {
  x: number
  y: number
}

/**
 * Computes deterministic pinned anchors for every `:Pathogen` node: one at the origin,
 * two at horizontal poles, and three or more evenly spaced on a circle starting at the
 * top. Pathogens are ordered by name then ID so positions are stable, and there is no
 * cap on how many can be pinned at once. The ring radius grows with the square root of
 * the total node count, keeping pathogen anchors on the outside while the connected
 * nodes settle inside. Two pathogens use the same dynamic offset on horizontal poles so
 * heavily connected pairs separate cleanly. Returns an empty map when disabled or when
 * no pathogens exist.
 */
export function computePathogenPinMap(
  nodes: ReadonlyArray<GraphNode>,
  enabled: boolean,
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
    const offset = Math.max(
      MIN_RING_RADIUS,
      Math.sqrt(nodes.length) * RING_RADIUS_PER_SQRT_NODE,
    )
    pinMap.set(pathogens[0].id, { x: -offset, y: 0 })
    pinMap.set(pathogens[1].id, { x: offset, y: 0 })
  } else {
    const radius = Math.max(
      MIN_RING_RADIUS,
      Math.sqrt(nodes.length) * RING_RADIUS_PER_SQRT_NODE,
    )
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
