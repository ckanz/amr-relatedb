import { useMemo } from 'react'
import { projectVisibleGraph, type ProjectedGraph } from '../graph/layerProjection'
import type { GraphDisplayOptions, GraphNode, GraphRel, QueryFilters } from '../types/amr'

const NO_PROTECTED_IDS: ReadonlyArray<string> = Object.freeze([])

/**
 * Memoized {@link projectVisibleGraph}: the subset of the loaded graph shown for the current
 * display layers. The inputs are never mutated, so toggling a layer back on restores hidden
 * elements. Callers should memoize `protectedNodeIds` to keep the result identity stable.
 */
export function useVisibleGraph(
  nodes: ReadonlyMap<string, GraphNode>,
  relationships: ReadonlyMap<string, GraphRel>,
  filters: QueryFilters,
  displayOptions: GraphDisplayOptions,
  protectedNodeIds: ReadonlySet<string> | ReadonlyArray<string> = NO_PROTECTED_IDS,
): ProjectedGraph {
  return useMemo(
    () => projectVisibleGraph(nodes, relationships, filters, displayOptions, protectedNodeIds),
    [nodes, relationships, filters, displayOptions, protectedNodeIds],
  )
}
