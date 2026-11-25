import type { GraphNode, HarborsEdge, NodeLabel, QueryFilters } from './amr'

export interface NodeDetails {
  node: GraphNode
  neighborCounts: Record<string, number>
  harbors: {
    total: number
    matching: number
    plasmidBorne: number
  }
}

export type PrevalenceBreakdownRow = Omit<HarborsEdge, 'from' | 'to'> & {
  counterpartId: string
  counterpartName: string
  isPriority: boolean
}

export interface PrevalenceBreakdown {
  rows: PrevalenceBreakdownRow[]
  totalMatching: number
}

export interface InspectorLoaders {
  loadDetails: (nodeId: string, label: NodeLabel, filters: QueryFilters) => Promise<NodeDetails>
  loadBreakdown: (
    nodeId: string,
    label: NodeLabel,
    filters: QueryFilters,
    limit: number,
  ) => Promise<PrevalenceBreakdown>
}
