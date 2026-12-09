import { compareIds, compareNames } from '../db/sorting'
import type { GraphNode } from '../types/amr'

/** Maximum number of pathogens that receive pinned anchor positions. */
export const MAX_PINNED_PATHOGENS = 6

const MIN_RING_RADIUS = 380
// Keep the area available per node roughly constant so the ring always encloses the
// connected subgraph: radius grows with the square root of the total node count.
const RING_RADIUS_PER_SQRT_NODE = 100

/** Fixed layout coordinates for a pinned node. */
export interface PinPosition {
  x: number
  y: number
}

/** Result of anchor computation: positions by node ID plus the auto-unpin signal. */
export interface PathogenPinResult {
  /** Pathogen ID to pinned position; empty when pinning is off, not applicable, or paused. */
  pinMap: ReadonlyMap<string, PinPosition>
  /** True when pinning is enabled but more than `MAX_PINNED_PATHOGENS` pathogens are visible. */
  isAutoUnpinned: boolean
}

/**
 * Computes deterministic pinned anchors for `:Pathogen` nodes: one at the origin, two at
 * horizontal poles, and 3..6 evenly spaced on a circle starting at the top. Pathogens are
 * ordered by name then ID so positions are stable. Returns an empty map when disabled, when
 * no pathogens exist, or when more than six exist (flagged via `isAutoUnpinned`, which is
 * only true while `enabled`). The ring radius grows with the square root of the total node
 * count, keeping pathogen anchors on the outside while the connected nodes settle inside. Two
 * pathogens use the same dynamic offset on horizontal poles so heavily connected pairs separate
 * cleanly.
 */
export function computePathogenPinMap(
  nodes: ReadonlyArray<GraphNode>,
  enabled: boolean,
): PathogenPinResult {
  const pathogens = nodes
    .filter((node) => node.label === 'Pathogen')
    .sort((a, b) => {
      const aName = typeof a.properties.name === 'string' ? a.properties.name : a.id
      const bName = typeof b.properties.name === 'string' ? b.properties.name : b.id
      return compareNames(aName, bName) || compareIds(a.id, b.id)
    })
  const pinMap = new Map<string, PinPosition>()
  const isAutoUnpinned = enabled && pathogens.length > MAX_PINNED_PATHOGENS

  if (!enabled || pathogens.length === 0 || isAutoUnpinned) {
    return { pinMap, isAutoUnpinned }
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

  return { pinMap, isAutoUnpinned }
}
