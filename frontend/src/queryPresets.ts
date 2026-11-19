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

export const DEFAULT_ACTIVE_QUERY: ActiveQuery = {
  type: 'preset',
  presetId: 'superbug-hubs',
}

export function executeActiveQuery(
  query: ActiveQuery,
  filters: QueryFilters,
): Promise<GraphQueryResult> {
  if (query.type === 'search') {
    return searchSubgraph(query.term, filters)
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
