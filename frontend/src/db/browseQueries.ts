import type { QueryFilters } from '../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../types/amr'
import type { AtlasDimension } from './atlasQueries'
import { getAtlasHubSummaries } from './atlasQueries'
import { fetchHubNodeGraph } from './cypherFragments'
import { queryLimits } from './queryLimits'
import type { GraphQueryResult } from './queries'
import { expandNodeNeighborhood } from './queries'
import { compareIds, compareNames } from './sorting'
import { mergeGraphData } from './transform'

/** Atlas dimensions that can serve as browse-list hubs. */
export type BrowseDimension = AtlasDimension

/** Filtered hub metadata used by the browse directory. */
export interface BrowseEntity {
  id: string
  name: string
  label: BrowseDimension
  geneCount: number
  plasmidBorneCount: number
  isPriority: boolean
}

/** Lists hubs with matching genes, ranked by gene count then stable name and ID. */
export async function listBrowseEntities(
  dimension: BrowseDimension,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
): Promise<BrowseEntity[]> {
  const summaries = await getAtlasHubSummaries(dimension, filters)
  const entities = summaries
    .filter((hub) => hub.geneCount > 0)
    .map((hub) => ({
      id: hub.id,
      name: hub.name,
      label: hub.label,
      geneCount: hub.geneCount,
      plasmidBorneCount: hub.plasmidBorneCount,
      isPriority: hub.isPriority,
    }))

  entities.sort(
    (a, b) =>
      b.geneCount - a.geneCount || compareNames(a.name, b.name) || compareIds(a.id, b.id),
  )

  return entities
}

/**
 * Loads a bounded hub neighborhood, fetching the hub separately when a zero limit or
 * filtering omitted it so the selected entity remains visible and selectable.
 */
export async function getHubSubgraph(
  nodeId: string,
  label: BrowseDimension,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = queryLimits(filters.maxNodes).expansion,
): Promise<GraphQueryResult> {
  const neighborhood = await expandNodeNeighborhood(nodeId, label, filters, limit)
  if (neighborhood.data.nodes.some((node) => node.id === nodeId)) {
    return neighborhood
  }

  const hub = await fetchHubNodeGraph(nodeId, label)
  return {
    data: mergeGraphData(hub.data, neighborhood.data),
    truncated: neighborhood.truncated,
    elapsedMs: neighborhood.elapsedMs + hub.elapsedMs,
  }
}
