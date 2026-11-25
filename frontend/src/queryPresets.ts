import { getFullHubSubgraph, type AtlasDimension } from './db/atlasQueries'
import {
  getHubSubgraph,
  getResistancePathway,
  type BrowseDimension,
  type PathwayQueryResult,
} from './db/browseQueries'
import {
  expandNodeNeighborhood,
  getSuperbugHubs,
  searchSubgraph,
  type GraphQueryResult,
} from './db/queries'
import type { QueryFilters } from './types/amr'

export const PRESET_QUERIES = [
  { id: 'superbug-hubs', label: 'Superbug Hubs' },
  { id: 'carbapenem-resistance', label: 'Carbapenem Resistance', term: 'carbapenem' },
  {
    id: 'efflux-pumps',
    label: 'Efflux Pumps',
    nodeId: 'mech_antibiotic_efflux',
    nodeLabel: 'Mechanism',
  },
] as const

export type PresetId = (typeof PRESET_QUERIES)[number]['id']

export type ActiveQuery =
  | { type: 'search'; term: string }
  | { type: 'preset'; presetId: PresetId }
  | { type: 'hub'; hubId: string; hubName: string; dimension: AtlasDimension }
  | { type: 'browseHub'; nodeId: string; label: BrowseDimension; name: string }
  | {
      type: 'pathway'
      pathogenId: string
      drugClassId: string
      pathogenName: string
      drugClassName: string
    }

export const DEFAULT_ACTIVE_QUERY: ActiveQuery = {
  type: 'preset',
  presetId: 'superbug-hubs',
}

export function executeActiveQuery(
  query: Extract<ActiveQuery, { type: 'pathway' }>,
  filters: QueryFilters,
): Promise<PathwayQueryResult>
export function executeActiveQuery(
  query: ActiveQuery,
  filters: QueryFilters,
): Promise<GraphQueryResult | PathwayQueryResult>
export async function executeActiveQuery(
  query: ActiveQuery,
  filters: QueryFilters,
): Promise<GraphQueryResult | PathwayQueryResult> {
  if (query.type === 'search') {
    return searchSubgraph(query.term, filters)
  }

  if (query.type === 'hub') {
    const startedAt = performance.now()
    const data = await getFullHubSubgraph(query.hubId, query.dimension, filters, 100)
    return {
      data,
      truncated: data.rels.length === 100,
      elapsedMs: performance.now() - startedAt,
    }
  }

  if (query.type === 'browseHub') {
    return getHubSubgraph(query.nodeId, query.label, filters)
  }

  if (query.type === 'pathway') {
    return getResistancePathway(query.pathogenId, query.drugClassId, filters)
  }

  switch (query.presetId) {
    case 'superbug-hubs':
      return getSuperbugHubs(filters)
    case 'carbapenem-resistance':
      return searchSubgraph('carbapenem', filters)
    case 'efflux-pumps':
      return expandNodeNeighborhood('mech_antibiotic_efflux', 'Mechanism', filters)
  }
}

export function getActiveViewTitle(query: ActiveQuery): string {
  if (query.type === 'search') {
    return `Search: ${query.term}`
  }
  if (query.type === 'hub') {
    return `Hub: ${query.hubName}`
  }
  if (query.type === 'browseHub') {
    return `Hub: ${query.name}`
  }
  if (query.type === 'pathway') {
    return `Pathway: ${query.pathogenName} → ${query.drugClassName}`
  }

  return PRESET_QUERIES.find((preset) => preset.id === query.presetId)?.label ?? 'Graph view'
}
