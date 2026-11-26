import type { GraphNode, HarborsEdge, NodeLabel, QueryFilters } from './amr'

/** Selected-node properties and relationship counts shown by the inspector. */
export interface NodeDetails {
  node: GraphNode
  neighborCounts: Record<string, number>
  harbors: {
    total: number
    matching: number
    plasmidBorne: number
  }
}

/** One pathogen–gene measurement row, including display metadata for its counterpart. */
export type PrevalenceBreakdownRow = Omit<HarborsEdge, 'from' | 'to'> & {
  counterpartId: string
  counterpartName: string
  isPriority: boolean
}

/** A bounded prevalence page plus the full count of rows matching current filters. */
export interface PrevalenceBreakdown {
  rows: PrevalenceBreakdownRow[]
  totalMatching: number
}

/**
 * Async inspector data contract. Dependency injection lets the standalone app query
 * Relate while the MCP widget serves validated snapshots supplied by its host.
 */
export interface InspectorLoaders {
  loadDetails: (nodeId: string, label: NodeLabel, filters: QueryFilters) => Promise<NodeDetails>
  loadBreakdown: (
    nodeId: string,
    label: NodeLabel,
    filters: QueryFilters,
    limit: number,
  ) => Promise<PrevalenceBreakdown>
}
