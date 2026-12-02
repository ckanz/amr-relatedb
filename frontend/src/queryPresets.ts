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
import { getPathogenFocusSubgraph } from './db/pathogenQueries'
import { queryLimits } from './db/queryLimits'
import type { QueryFilters } from './types/amr'

/** Curated query definitions displayed by the preset picker, in display order. */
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

/** Literal identifiers derived from the curated preset definitions. */
export type PresetId = (typeof PRESET_QUERIES)[number]['id']

/** Discriminated query intent shared by navigation, execution, and view headings. */
export type ActiveQuery =
  | { type: 'search'; term: string }
  | { type: 'preset'; presetId: PresetId }
  | { type: 'hub'; hubId: string; hubName: string; dimension: AtlasDimension }
  | { type: 'browseHub'; nodeId: string; label: BrowseDimension; name: string }
  | { type: 'pathogens'; pathogenIds: string[]; pathogenNames: string[] }
  | {
      type: 'pathway'
      pathogenId: string
      drugClassId: string
      pathogenName: string
      drugClassName: string
    }

/**
 * Fallback landing view. The app normally lands on a focused pathogen (see
 * `getDefaultLandingPathogen`); this preset is used only when none can be resolved.
 */
export const DEFAULT_ACTIVE_QUERY: ActiveQuery = {
  type: 'preset',
  presetId: 'superbug-hubs',
}

/**
 * Atlas card handoffs keep their historical 100-row preview for the numbered
 * tiers, but the Max tier deliberately loads the full filtered neighborhood.
 */
function hubHandoffLimit(filters: QueryFilters): number {
  return filters.maxNodes === 'max' ? queryLimits(filters.maxNodes).expansion : 100
}

/** Executes a pathway query while preserving its `pathwayFound` result metadata. */
export function executeActiveQuery(
  query: Extract<ActiveQuery, { type: 'pathway' }>,
  filters: QueryFilters,
): Promise<PathwayQueryResult>
/** Dispatches any active query to its corresponding database operation. */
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
    const limit = hubHandoffLimit(filters)
    const data = await getFullHubSubgraph(query.hubId, query.dimension, filters, limit)
    return {
      data,
      truncated: data.rels.length === limit,
      elapsedMs: performance.now() - startedAt,
    }
  }

  if (query.type === 'browseHub') {
    return getHubSubgraph(query.nodeId, query.label, filters)
  }

  if (query.type === 'pathogens') {
    return getPathogenFocusSubgraph(query.pathogenIds, filters)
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

/**
 * IDs of the nodes a query is "about" (an Atlas or Browse hub, or the efflux preset's
 * mechanism) so display-layer toggles never hide the subject of the current view.
 */
export function getProtectedNodeIds(query: ActiveQuery | null): string[] {
  if (query === null) {
    return []
  }
  if (query.type === 'hub') {
    return [query.hubId]
  }
  if (query.type === 'browseHub') {
    return [query.nodeId]
  }
  if (query.type === 'preset' && query.presetId === 'efflux-pumps') {
    return ['mech_antibiotic_efflux']
  }
  return []
}

/** Builds the workspace heading from query-specific names, terms, or preset labels. */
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
  if (query.type === 'pathogens') {
    const [first, second] = query.pathogenNames
    if (query.pathogenNames.length === 1) {
      return `Pathogen: ${first}`
    }
    if (query.pathogenNames.length === 2) {
      return `Compare: ${first} vs. ${second}`
    }
    return `Compare: ${query.pathogenNames.length} Pathogens`
  }
  if (query.type === 'pathway') {
    return `Pathway: ${query.pathogenName} → ${query.drugClassName}`
  }

  return PRESET_QUERIES.find((preset) => preset.id === query.presetId)?.label ?? 'Graph view'
}
