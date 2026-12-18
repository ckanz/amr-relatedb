import { getDrugClassFocusSubgraph } from './db/drugClassQueries'
import { getSuperbugHubs, searchSubgraph, type GraphQueryResult } from './db/queries'
import { getPathogenFocusSubgraph } from './db/pathogenQueries'
import type { QueryFilters } from './types/amr'

/** Curated query definitions; the superbug hubs preset is the fallback landing view. */
export const PRESET_QUERIES = [{ id: 'superbug-hubs', label: 'Superbug Hubs' }] as const

/** Literal identifiers derived from the curated preset definitions. */
export type PresetId = (typeof PRESET_QUERIES)[number]['id']

/** Discriminated query intent shared by navigation and execution. */
export type ActiveQuery =
  | { type: 'search'; term: string }
  | { type: 'preset'; presetId: PresetId }
  | { type: 'pathogens'; pathogenIds: string[]; pathogenNames: string[] }
  | { type: 'drugClasses'; drugClassIds: string[]; drugClassNames: string[] }

/**
 * Fallback landing view. The app normally lands on a focused pathogen (see
 * `getDefaultLandingPathogen`); this preset is used only when none can be resolved.
 */
export const DEFAULT_ACTIVE_QUERY: ActiveQuery = {
  type: 'preset',
  presetId: 'superbug-hubs',
}

/** Dispatches any active query to its corresponding database operation. */
export async function executeActiveQuery(
  query: ActiveQuery,
  filters: QueryFilters,
): Promise<GraphQueryResult> {
  if (query.type === 'search') {
    return searchSubgraph(query.term, filters)
  }

  if (query.type === 'pathogens') {
    return getPathogenFocusSubgraph(query.pathogenIds, filters)
  }

  if (query.type === 'drugClasses') {
    return getDrugClassFocusSubgraph(query.drugClassIds, filters)
  }

  switch (query.presetId) {
    case 'superbug-hubs':
      return getSuperbugHubs(filters)
  }
}

/**
 * IDs of the nodes a query is "about" (the focused/compared pathogens and antibiotics).
 * Layer toggles still hide them, but automatic clean-up (e.g. pruning nodes left without
 * visible links) never does. The MCP server sends the same IDs as its `protectedNodeIds`
 * hint, keeping both entry points identical.
 */
export function getProtectedNodeIds(query: ActiveQuery | null): string[] {
  if (query === null) {
    return []
  }
  if (query.type === 'pathogens') {
    return query.pathogenIds
  }
  if (query.type === 'drugClasses') {
    return query.drugClassIds
  }
  return []
}

/**
 * Legend summary of what the user focused or compared from the sidebar, e.g. "Focused on
 * 1 pathogen" or "Comparing 3 antibiotics". Searches and presets return `null`.
 */
export function getFocusSummary(query: ActiveQuery | null): string | null {
  if (query?.type === 'pathogens') {
    return focusSummary(query.pathogenIds.length, 'pathogen', 'pathogens')
  }
  if (query?.type === 'drugClasses') {
    return focusSummary(query.drugClassIds.length, 'antibiotic', 'antibiotics')
  }
  return null
}

function focusSummary(count: number, singular: string, plural: string): string | null {
  if (count === 0) {
    return null
  }
  return count === 1 ? `Focused on 1 ${singular}` : `Comparing ${count} ${plural}`
}

/** Builds a compact active-view label from query-specific names, terms, or preset labels. */
export function getActiveViewTitle(query: ActiveQuery): string {
  if (query.type === 'search') {
    return `Search: ${query.term}`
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
  if (query.type === 'drugClasses') {
    const [first, second] = query.drugClassNames
    if (query.drugClassNames.length === 1) {
      return `Antibiotic: ${first}`
    }
    if (query.drugClassNames.length === 2) {
      return `Compare: ${first} vs. ${second}`
    }
    return `Compare: ${query.drugClassNames.length} Antibiotics`
  }
  return PRESET_QUERIES.find((preset) => preset.id === query.presetId)?.label ?? 'Graph view'
}
