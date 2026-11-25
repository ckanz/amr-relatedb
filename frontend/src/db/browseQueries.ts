import type { QueryFilters, RelateWireNode } from '../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../types/amr'
import type { AtlasDimension } from './atlasQueries'
import { getAtlasHubSummaries } from './atlasQueries'
import { queryLimits } from './queryLimits'
import type { GraphQueryResult } from './queries'
import { expandNodeNeighborhood } from './queries'
import { runCypher } from './relateClient'
import { mergeGraphData, toGraphData } from './transform'

export type BrowseDimension = AtlasDimension

export interface BrowseEntity {
  id: string
  name: string
  label: BrowseDimension
  geneCount: number
  plasmidBorneCount: number
  isPriority: boolean
}

export interface PathwayQueryResult extends GraphQueryResult {
  pathwayFound: boolean
}

interface HubNodeRow {
  n: RelateWireNode
}

type PathwayRow = Record<string, unknown> & {
  pathwayGeneId: string
}

function compareNames(a: string, b: string): number {
  const lowerA = a.toLowerCase()
  const lowerB = b.toLowerCase()
  if (lowerA < lowerB) return -1
  if (lowerA > lowerB) return 1
  return 0
}

function compareIds(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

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

async function getHubNode(nodeId: string, label: BrowseDimension) {
  const result = await runCypher<HubNodeRow>(`MATCH (n:${label} {id: $id}) RETURN n`, {
    id: nodeId,
  })
  const data = toGraphData(result.rows)
  if (data.nodes.length === 0) {
    throw new Error(`Browse hub not found: ${label} ${nodeId}`)
  }

  return { data, elapsedMs: result.elapsed_ms }
}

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

  const hub = await getHubNode(nodeId, label)
  return {
    data: mergeGraphData(hub.data, neighborhood.data),
    truncated: neighborhood.truncated,
    elapsedMs: neighborhood.elapsedMs + hub.elapsedMs,
  }
}

export async function getResistancePathway(
  pathogenId: string,
  drugClassId: string,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = queryLimits(filters.maxNodes).pathway,
): Promise<PathwayQueryResult> {
  const result = await runCypher<PathwayRow>(
    `
      MATCH (p:Pathogen {id: $pathogenId})-[h:HARBORS]->(g:ResistanceGene)-[c:CONFERS_RESISTANCE_TO]->(d:DrugClass {id: $drugClassId})
      WHERE ($priorityOnly = false OR p.isPriority = true)
        AND (CASE WHEN $includeStrictVariants THEN h.strictVariantPct ELSE h.perfectPct END) >= $minPrevalence
      WITH DISTINCT p, h, g, c, d
      ORDER BY (CASE WHEN $includeStrictVariants THEN h.strictVariantPct ELSE h.perfectPct END) DESC,
               g.name ASC, g.id ASC
      LIMIT $limit
      OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)
      RETURN p, h, g, c, d, u, m, g.id AS pathwayGeneId
    `,
    {
      pathogenId,
      drugClassId,
      priorityOnly: filters.priorityOnly,
      minPrevalence: filters.minPrevalence,
      includeStrictVariants: filters.includeStrictVariants,
      limit,
    },
  )

  if (result.rows.length > 0) {
    const pathwayCount = new Set(result.rows.map((row) => row.pathwayGeneId)).size
    return {
      data: toGraphData(result.rows),
      truncated: pathwayCount === limit,
      elapsedMs: result.elapsed_ms,
      pathwayFound: true,
    }
  }

  const endpoints = await runCypher<Record<string, unknown>>(
    `
      MATCH (p:Pathogen {id: $pathogenId}), (d:DrugClass {id: $drugClassId})
      RETURN p, d
    `,
    { pathogenId, drugClassId },
  )

  return {
    data: toGraphData(endpoints.rows),
    truncated: false,
    elapsedMs: result.elapsed_ms + endpoints.elapsed_ms,
    pathwayFound: false,
  }
}
