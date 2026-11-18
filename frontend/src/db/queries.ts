import type {
  GraphData,
  GraphNode,
  HarborsEdge,
  NodeLabel,
  QueryFilters,
  RelateWireNode,
} from '../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../types/amr'
import { runCypher } from './relateClient'
import { toGraphData } from './transform'

export interface GraphQueryResult {
  data: GraphData
  truncated: boolean
  elapsedMs: number
}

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

interface CountRow {
  count: number
}

interface NeighborCountRow {
  type: string
  count: number
}

interface PathogenIdRow {
  pathogenId: string
}

interface NodeRow {
  n: RelateWireNode
}

interface TotalMatchingRow {
  totalMatching: number
}

const LABELED_NODE_MATCH: Record<NodeLabel, string> = {
  Pathogen: 'MATCH (n:Pathogen {id: $id})',
  ResistanceGene: 'MATCH (n:ResistanceGene {id: $id})',
  DrugClass: 'MATCH (n:DrugClass {id: $id})',
  Mechanism: 'MATCH (n:Mechanism {id: $id})',
}

const ACTIVE_PREVALENCE =
  'CASE WHEN $includeStrictVariants THEN r.strictVariantPct ELSE r.perfectPct END'
const ACTIVE_PLASMID_PREVALENCE =
  'CASE WHEN $includeStrictVariants THEN r.strictVariantPlasmidPct ELSE r.perfectPlasmidPct END'
const HARBORS_PATHOGEN = 'CASE WHEN n:Pathogen THEN n ELSE m END'
const HARBORS_FILTER = `
  ($priorityOnly = false OR p.isPriority = true)
  AND (${ACTIVE_PREVALENCE}) >= $minPrevalence
`

function queryFilters(filters: QueryFilters): Record<string, unknown> {
  return {
    priorityOnly: filters.priorityOnly,
    minPrevalence: filters.minPrevalence,
    includeStrictVariants: filters.includeStrictVariants,
  }
}

function graphResult(
  rows: Array<Record<string, unknown>>,
  elapsedMs: number,
  limit: number,
): GraphQueryResult {
  return {
    data: toGraphData(rows),
    truncated: rows.length === limit,
    elapsedMs,
  }
}

export async function searchSubgraph(
  term: string,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = 40,
): Promise<GraphQueryResult> {
  const result = await runCypher<Record<string, unknown>>(
    `
      MATCH (p:Pathogen)-[r1:HARBORS]->(g:ResistanceGene)-[r2:CONFERS_RESISTANCE_TO]->(d:DrugClass)
      WHERE ($priorityOnly = false OR p.isPriority = true)
        AND (CASE WHEN $includeStrictVariants THEN r1.strictVariantPct ELSE r1.perfectPct END) >= $minPrevalence
        AND (toLower(p.name) CONTAINS toLower($term)
             OR toLower(g.name) CONTAINS toLower($term)
             OR toLower(d.name) CONTAINS toLower($term))
      RETURN p, r1, g, r2, d
      LIMIT $limit
    `,
    { ...queryFilters(filters), term, limit },
  )

  return graphResult(result.rows, result.elapsed_ms, limit)
}

export async function expandNodeNeighborhood(
  nodeId: string,
  label: NodeLabel,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = 50,
): Promise<GraphQueryResult> {
  const result = await runCypher<Record<string, unknown>>(
    `
      ${LABELED_NODE_MATCH[label]}-[r]-(m)
      WITH n, r, m, ${HARBORS_PATHOGEN} AS p
      WHERE type(r) <> 'HARBORS' OR (${HARBORS_FILTER})
      RETURN n, r, m
      LIMIT $limit
    `,
    { id: nodeId, ...queryFilters(filters), limit },
  )

  return graphResult(result.rows, result.elapsed_ms, limit)
}

export async function getSuperbugHubs(
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
): Promise<GraphQueryResult> {
  const params = queryFilters(filters)
  const ranking = await runCypher<PathogenIdRow>(
    `
      MATCH (p:Pathogen)-[r1:HARBORS]->(g:ResistanceGene)-[r2:CONFERS_RESISTANCE_TO]->(d:DrugClass)
      WHERE ($priorityOnly = false OR p.isPriority = true)
        AND (CASE WHEN $includeStrictVariants THEN r1.strictVariantPct ELSE r1.perfectPct END) >= $minPrevalence
      WITH p, count(DISTINCT d) AS drugClassCount
      ORDER BY drugClassCount DESC, p.name ASC
      LIMIT 5
      RETURN p.id AS pathogenId
    `,
    params,
  )
  const pathogenIds = ranking.rows.map((row) => row.pathogenId)

  if (pathogenIds.length === 0) {
    return graphResult([], ranking.elapsed_ms, 80)
  }

  const pathways = await runCypher<Record<string, unknown>>(
    `
      MATCH (p:Pathogen)-[r1:HARBORS]->(g:ResistanceGene)-[r2:CONFERS_RESISTANCE_TO]->(d:DrugClass)
      WHERE p.id IN $pathogenIds
        AND ($priorityOnly = false OR p.isPriority = true)
        AND (CASE WHEN $includeStrictVariants THEN r1.strictVariantPct ELSE r1.perfectPct END) >= $minPrevalence
      RETURN p, r1, g, r2, d
      LIMIT 80
    `,
    { ...params, pathogenIds },
  )

  return graphResult(pathways.rows, ranking.elapsed_ms + pathways.elapsed_ms, 80)
}

async function harborsCount(
  nodeId: string,
  label: NodeLabel,
  filters?: QueryFilters,
  plasmidOnly = false,
): Promise<number> {
  const hasFilters = filters !== undefined
  const result = await runCypher<CountRow>(
    `
      ${LABELED_NODE_MATCH[label]}-[r:HARBORS]-(m)
      ${hasFilters ? `WITH r, ${HARBORS_PATHOGEN} AS p WHERE ${HARBORS_FILTER}` : ''}
      ${plasmidOnly ? `AND (${ACTIVE_PLASMID_PREVALENCE}) > 0` : ''}
      RETURN count(r) AS count
    `,
    { id: nodeId, ...queryFilters(filters ?? DEFAULT_QUERY_FILTERS) },
  )

  return result.rows[0]?.count ?? 0
}

export async function getNodeDetails(
  nodeId: string,
  label: NodeLabel,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
): Promise<NodeDetails> {
  const nodeResult = await runCypher<NodeRow>(`${LABELED_NODE_MATCH[label]} RETURN n`, {
    id: nodeId,
  })
  const node = toGraphData(nodeResult.rows).nodes[0]
  if (node === undefined) {
    throw new Error(`Node not found: ${label} ${nodeId}`)
  }

  const [outgoing, incoming, total, matching, plasmidBorne] = await Promise.all([
    runCypher<NeighborCountRow>(
      `${LABELED_NODE_MATCH[label]}-[r]->(m) RETURN type(r) AS type, count(r) AS count GROUP BY type`,
      { id: nodeId },
    ),
    runCypher<NeighborCountRow>(
      `${LABELED_NODE_MATCH[label]}<-[r]-(m) RETURN type(r) AS type, count(r) AS count GROUP BY type`,
      { id: nodeId },
    ),
    harborsCount(nodeId, label),
    harborsCount(nodeId, label, filters),
    harborsCount(nodeId, label, filters, true),
  ])

  const neighborCounts: Record<string, number> = {}
  for (const row of outgoing.rows) {
    neighborCounts[row.type] = row.count
  }
  for (const row of incoming.rows) {
    neighborCounts[`${row.type}_in`] = row.count
  }

  return {
    node,
    neighborCounts,
    harbors: { total, matching, plasmidBorne },
  }
}

export async function getPrevalenceBreakdown(
  nodeId: string,
  label: NodeLabel,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = 25,
): Promise<PrevalenceBreakdown> {
  if (label !== 'ResistanceGene' && label !== 'Pathogen') {
    throw new Error('Prevalence breakdown is only available for pathogens and resistance genes')
  }

  const params = { id: nodeId, ...queryFilters(filters) }
  const matchAndFilter = `
    ${LABELED_NODE_MATCH[label]}-[r:HARBORS]-(m)
    WITH n, r, m, ${HARBORS_PATHOGEN} AS p
    WHERE ${HARBORS_FILTER}
  `
  const [total, breakdown] = await Promise.all([
    runCypher<TotalMatchingRow>(`${matchAndFilter} RETURN count(r) AS totalMatching`, params),
    runCypher<PrevalenceBreakdownRow>(
      `
        ${matchAndFilter}
        RETURN m.id AS counterpartId,
               m.name AS counterpartName,
               p.isPriority AS isPriority,
               r.perfectPct AS perfectPct,
               r.perfectSource AS perfectSource,
               r.perfectChromosomePct AS perfectChromosomePct,
               r.perfectPlasmidPct AS perfectPlasmidPct,
               r.perfectWgsPct AS perfectWgsPct,
               r.perfectGenomicIslandPct AS perfectGenomicIslandPct,
               r.strictVariantPct AS strictVariantPct,
               r.strictVariantSource AS strictVariantSource,
               r.strictVariantChromosomePct AS strictVariantChromosomePct,
               r.strictVariantPlasmidPct AS strictVariantPlasmidPct,
               r.strictVariantWgsPct AS strictVariantWgsPct,
               r.strictVariantGenomicIslandPct AS strictVariantGenomicIslandPct
        ORDER BY (${ACTIVE_PREVALENCE}) DESC, m.name ASC
        LIMIT $limit
      `,
      { ...params, limit },
    ),
  ])

  return {
    rows: breakdown.rows,
    totalMatching: total.rows[0]?.totalMatching ?? 0,
  }
}
