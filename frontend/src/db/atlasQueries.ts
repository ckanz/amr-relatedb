import type { GraphData, QueryFilters, RelateWireNode } from '../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../types/amr'
import { expandNodeNeighborhood } from './queries'
import { runCypher } from './relateClient'
import { mergeGraphData, toGraphData } from './transform'

export type AtlasDimension = 'Pathogen' | 'DrugClass' | 'Mechanism'
export type AtlasSortKey = 'geneCount' | 'plasmidCount' | 'name'

export interface AtlasHubSummary {
  id: string
  name: string
  label: AtlasDimension
  isPriority: boolean
  geneCount: number
  plasmidBorneCount: number
  plasmidSharePct: number
}

export interface AtlasDirectoryOptions {
  sortBy?: AtlasSortKey
  page?: number
  pageSize?: number
  filterText?: string
}

export interface AtlasDirectoryPage {
  items: AtlasHubSummary[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

export type AtlasDimensionCounts = Record<AtlasDimension, number>

interface AtlasHubRow {
  id: string
  name: string
  isPriority: boolean | null
  geneCount: number
  plasmidBorneCount: number
}

interface AtlasDimensionCountRow {
  pathogenCount: number
  drugClassCount: number
  mechanismCount: number
}

interface HubNodeRow {
  n: RelateWireNode
}

const ACTIVE_PREVALENCE =
  'CASE WHEN $includeStrictVariants THEN h.strictVariantPct ELSE h.perfectPct END'
const ACTIVE_PLASMID_PREVALENCE =
  'CASE WHEN $includeStrictVariants THEN h.strictVariantPlasmidPct ELSE h.perfectPlasmidPct END'
const MATCHING_HARBORS = `
  ($priorityOnly = false OR p.isPriority = true)
  AND (${ACTIVE_PREVALENCE}) >= $minPrevalence
`
const PLASMID_GENE = `CASE WHEN (${ACTIVE_PLASMID_PREVALENCE}) > 0 THEN g END`

const DIRECTORY_QUERIES: Record<AtlasDimension, string> = {
  Pathogen: `
    MATCH (hub:Pathogen)
    WHERE $priorityOnly = false OR hub.isPriority = true
    OPTIONAL MATCH (hub)-[h:HARBORS]->(g:ResistanceGene)
    WHERE (${ACTIVE_PREVALENCE}) >= $minPrevalence
    WITH hub, count(DISTINCT g) AS geneCount,
         count(DISTINCT ${PLASMID_GENE}) AS plasmidBorneCount
    RETURN hub.id AS id, hub.name AS name, hub.isPriority AS isPriority,
           geneCount, plasmidBorneCount
  `,
  DrugClass: `
    MATCH (hub:DrugClass)
    OPTIONAL MATCH (hub)<-[:CONFERS_RESISTANCE_TO]-(g:ResistanceGene)<-[h:HARBORS]-(p:Pathogen)
    WHERE ${MATCHING_HARBORS}
    WITH hub, count(DISTINCT g) AS geneCount,
         count(DISTINCT ${PLASMID_GENE}) AS plasmidBorneCount
    RETURN hub.id AS id, hub.name AS name, null AS isPriority,
           geneCount, plasmidBorneCount
  `,
  Mechanism: `
    MATCH (hub:Mechanism)
    OPTIONAL MATCH (hub)<-[:USES_MECHANISM]-(g:ResistanceGene)<-[h:HARBORS]-(p:Pathogen)
    WHERE ${MATCHING_HARBORS}
    WITH hub, count(DISTINCT g) AS geneCount,
         count(DISTINCT ${PLASMID_GENE}) AS plasmidBorneCount
    RETURN hub.id AS id, hub.name AS name, null AS isPriority,
           geneCount, plasmidBorneCount
  `,
}

function queryFilters(filters: QueryFilters): Record<string, unknown> {
  return {
    priorityOnly: filters.priorityOnly,
    minPrevalence: filters.minPrevalence,
    includeStrictVariants: filters.includeStrictVariants,
  }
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

function compareHubs(a: AtlasHubSummary, b: AtlasHubSummary, sortBy: AtlasSortKey): number {
  if (sortBy === 'geneCount' && a.geneCount !== b.geneCount) {
    return b.geneCount - a.geneCount
  }
  if (sortBy === 'plasmidCount' && a.plasmidBorneCount !== b.plasmidBorneCount) {
    return b.plasmidBorneCount - a.plasmidBorneCount
  }

  return compareNames(a.name, b.name) || compareIds(a.id, b.id)
}

export async function getAtlasHubSummaries(
  dimension: AtlasDimension,
  filters: QueryFilters,
): Promise<AtlasHubSummary[]> {
  const result = await runCypher<AtlasHubRow>(DIRECTORY_QUERIES[dimension], queryFilters(filters))

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    label: dimension,
    isPriority: dimension === 'Pathogen' && row.isPriority === true,
    geneCount: row.geneCount,
    plasmidBorneCount: row.plasmidBorneCount,
    plasmidSharePct:
      row.geneCount === 0
        ? 0
        : Math.round((row.plasmidBorneCount / row.geneCount) * 1000) / 10,
  }))
}

export async function getAtlasDirectory(
  dimension: AtlasDimension,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  { sortBy = 'geneCount', page = 1, pageSize = 12, filterText = '' }: AtlasDirectoryOptions = {},
): Promise<AtlasDirectoryPage> {
  const summaries = await getAtlasHubSummaries(dimension, filters)
  const normalizedFilter = filterText.trim().toLowerCase()
  const matching = summaries.filter((hub) =>
    hub.name.toLowerCase().includes(normalizedFilter),
  )
  matching.sort((a, b) => compareHubs(a, b, sortBy))

  const normalizedPageSize = Math.max(1, Math.floor(pageSize))
  const totalCount = matching.length
  const totalPages = Math.ceil(totalCount / normalizedPageSize)
  const requestedPage = Math.max(1, Math.floor(page))
  const currentPage = totalPages === 0 ? 1 : Math.min(requestedPage, totalPages)
  const offset = (currentPage - 1) * normalizedPageSize

  return {
    items: matching.slice(offset, offset + normalizedPageSize),
    totalCount,
    page: currentPage,
    pageSize: normalizedPageSize,
    totalPages,
  }
}

export async function getAtlasDimensionCounts(
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
): Promise<AtlasDimensionCounts> {
  const result = await runCypher<AtlasDimensionCountRow>(
    `
      MATCH (p:Pathogen)
      WHERE $priorityOnly = false OR p.isPriority = true
      WITH count(p) AS pathogenCount
      MATCH (d:DrugClass)
      WITH pathogenCount, count(d) AS drugClassCount
      MATCH (m:Mechanism)
      RETURN pathogenCount, drugClassCount, count(m) AS mechanismCount
    `,
    queryFilters(filters),
  )
  const counts = result.rows[0]

  return {
    Pathogen: counts?.pathogenCount ?? 0,
    DrugClass: counts?.drugClassCount ?? 0,
    Mechanism: counts?.mechanismCount ?? 0,
  }
}

async function getHubGraph(hubId: string, dimension: AtlasDimension): Promise<GraphData> {
  const result = await runCypher<HubNodeRow>(
    `MATCH (n:${dimension} {id: $id}) RETURN n`,
    { id: hubId },
  )
  const graph = toGraphData(result.rows)
  if (graph.nodes.length === 0) {
    throw new Error(`Atlas hub not found: ${dimension} ${hubId}`)
  }
  return graph
}

async function getBoundedHubGraph(
  hubId: string,
  dimension: AtlasDimension,
  filters: QueryFilters,
  limit: number,
): Promise<GraphData> {
  const normalizedLimit = Math.max(0, Math.floor(limit))
  const [hub, neighborhood] = await Promise.all([
    getHubGraph(hubId, dimension),
    normalizedLimit === 0
      ? Promise.resolve(null)
      : expandNodeNeighborhood(hubId, dimension, filters, normalizedLimit),
  ])

  return neighborhood === null ? hub : mergeGraphData(hub, neighborhood.data)
}

export async function getAtlasCardGraph(
  hubId: string,
  dimension: AtlasDimension,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  maxNeighbors = 30,
): Promise<GraphData> {
  return getBoundedHubGraph(hubId, dimension, filters, maxNeighbors)
}

export async function getFullHubSubgraph(
  hubId: string,
  dimension: AtlasDimension,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = 100,
): Promise<GraphData> {
  return getBoundedHubGraph(hubId, dimension, filters, limit)
}
