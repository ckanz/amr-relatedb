import type { NodeLabel, QueryFilters, RelateWireNode } from '../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../types/amr'
import type { GraphQueryResult } from '../types/graphQuery'
import type { NodeDetails, PrevalenceBreakdown, PrevalenceBreakdownRow } from '../types/inspector'
import {
  activePlasmidPctExpr,
  activePrevalenceExpr,
  harborsWhereClause,
  LABELED_NODE_MATCH,
} from './cypherFragments'
import { queryLimits, UNLIMITED_ROWS } from './queryLimits'
import { toQueryParams } from './queryParams'
import { runCypher } from './relateClient'
import { toGraphData } from './transform'

// doc:allow-trivial -- type-only compatibility re-export with no local behavior.
export type { GraphQueryResult } from '../types/graphQuery'
// doc:allow-trivial -- type-only compatibility re-exports with no local behavior.
export type { NodeDetails, PrevalenceBreakdown, PrevalenceBreakdownRow } from '../types/inspector'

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

const ACTIVE_PREVALENCE = activePrevalenceExpr('r')
const ACTIVE_PLASMID_PREVALENCE = activePlasmidPctExpr('r')
const HARBORS_PATHOGEN = 'CASE WHEN n:Pathogen THEN n ELSE m END'
const HARBORS_FILTER = harborsWhereClause('r', 'p')
const PATHWAY_MATCH =
  'MATCH (p:Pathogen)-[r1:HARBORS]->(g:ResistanceGene)-[r2:CONFERS_RESISTANCE_TO]->(d:DrugClass)'
const PATHWAY_ORDER = `ORDER BY (${activePrevalenceExpr('r1')}) DESC, p.name ASC, g.name ASC, d.name ASC`
// Search ranks at most this many matching pathways. Exact ranking needs a full scan of the
// pathway product, which costs ~250 ms on the full seed (and ~650 ms for one-letter terms
// because of the sort). The pool keeps the worst case at the cost of the full scan, while
// ranking stays exact for any term with up to this many matches.
const SEARCH_RANKING_POOL = 2000
const HUB_COUNT = 5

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

// Mechanism OPTIONAL MATCH rows multiply pathway rows, so saturation is measured in
// distinct pathways (the columns below) rather than raw rows.
const PATHWAY_KEY_COLUMNS =
  'p.id AS pathwayPathogenId, g.id AS pathwayGeneId, d.id AS pathwayDrugClassId'

function distinctPathwayCount(rows: Array<Record<string, unknown>>): number {
  return new Set(
    rows.map((row) => [row.pathwayPathogenId, row.pathwayGeneId, row.pathwayDrugClassId].join('|')),
  ).size
}

/**
 * Searches pathogen–gene–drug-class pathways case-insensitively and applies shared
 * prevalence filters. A bounded ranking pool avoids a full pathway-product sort, and
 * mechanisms are attached by `OPTIONAL MATCH` only after the final limit.
 */
export async function searchSubgraph(
  term: string,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = queryLimits(filters.maxNodes).search,
): Promise<GraphQueryResult> {
  // The Max tier must also bypass the bounded ranking pool, otherwise a search
  // would silently stop at 2,000 pathways before the final limit is applied.
  const rankingPool = limit === UNLIMITED_ROWS ? UNLIMITED_ROWS : SEARCH_RANKING_POOL
  const result = await runCypher<Record<string, unknown>>(
    `
      ${PATHWAY_MATCH}
      WHERE ${harborsWhereClause('r1', 'p')}
        AND (toLower(p.name) CONTAINS toLower($term)
             OR toLower(g.name) CONTAINS toLower($term)
             OR toLower(d.name) CONTAINS toLower($term))
      WITH p, r1, g, r2, d
      LIMIT $rankingPool
      WITH p, r1, g, r2, d
      ${PATHWAY_ORDER}
      LIMIT $limit
      OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)
      RETURN p, r1, g, r2, d, u, m, ${PATHWAY_KEY_COLUMNS}
    `,
    { ...toQueryParams(filters), term, limit, rankingPool },
  )

  return {
    data: toGraphData(result.rows),
    truncated: distinctPathwayCount(result.rows) === limit,
    elapsedMs: result.elapsed_ms,
  }
}

// Pathogens and genes carry HARBORS edges directly: drug-class/mechanism links come first,
// then HARBORS neighbors ranked by active prevalence.
function directNeighborhoodQuery(label: 'Pathogen' | 'ResistanceGene'): string {
  return `
    ${LABELED_NODE_MATCH[label]}-[r]-(m)
    WITH n, r, m, ${HARBORS_PATHOGEN} AS p
    WHERE type(r) <> 'HARBORS' OR (${HARBORS_FILTER})
    RETURN n, r, m
    ORDER BY CASE WHEN type(r) = 'HARBORS' THEN 1 ELSE 0 END ASC,
             (${ACTIVE_PREVALENCE}) DESC,
             m.name ASC
    LIMIT $limit
  `
}

// Drug classes and mechanisms have thousands of genes and no HARBORS edges of their own.
// Show only genes found in at least one pathogen under the current filters, ranked by how
// many such pathogens carry them and by their highest active prevalence.
function geneHubNeighborhoodQuery(label: 'DrugClass' | 'Mechanism'): string {
  return `
    ${LABELED_NODE_MATCH[label]}<-[r]-(m:ResistanceGene)<-[h:HARBORS]-(p:Pathogen)
    WHERE ${harborsWhereClause('h', 'p')}
    WITH n, r, m, count(DISTINCT p) AS pathogenCount, max(${activePrevalenceExpr('h')}) AS topPrevalence
    ORDER BY pathogenCount DESC, topPrevalence DESC, m.name ASC
    LIMIT $limit
    RETURN n, r, m
  `
}

/**
 * Expands a node with label-specific ranking. Drug-class and mechanism expansions
 * include only genes carried by pathogens that satisfy the current HARBORS filters.
 */
export async function expandNodeNeighborhood(
  nodeId: string,
  label: NodeLabel,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = queryLimits(filters.maxNodes).expansion,
): Promise<GraphQueryResult> {
  const cypher =
    label === 'Pathogen' || label === 'ResistanceGene'
      ? directNeighborhoodQuery(label)
      : geneHubNeighborhoodQuery(label)
  const result = await runCypher<Record<string, unknown>>(cypher, {
    id: nodeId,
    ...toQueryParams(filters),
    limit,
  })

  return graphResult(result.rows, result.elapsed_ms, limit)
}

/**
 * Loads the highest-ranked pathogen hubs and divides the pathway budget among them,
 * attaching mechanisms after each per-hub limit. Elapsed time aggregates both ranking and
 * pathway queries; any saturated per-hub budget marks the combined result as truncated.
 */
export async function getSuperbugHubs(
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = queryLimits(filters.maxNodes).hubs,
): Promise<GraphQueryResult> {
  const params = toQueryParams(filters)
  const ranking = await runCypher<PathogenIdRow>(
    `
      ${PATHWAY_MATCH}
      WHERE ${harborsWhereClause('r1', 'p')}
      WITH p, count(DISTINCT d) AS drugClassCount
      ORDER BY drugClassCount DESC, p.name ASC
      LIMIT ${HUB_COUNT}
      RETURN p.id AS pathogenId
    `,
    params,
  )
  const pathogenIds = ranking.rows.map((row) => row.pathogenId)

  if (pathogenIds.length === 0) {
    return graphResult([], ranking.elapsed_ms, limit)
  }

  // Split the pathway budget evenly so every ranked hub is visible, not just the first one.
  const perPathogenLimit = Math.max(1, Math.floor(limit / pathogenIds.length))
  const rows: Array<Record<string, unknown>> = []
  let elapsedMs = ranking.elapsed_ms
  let truncated = false

  for (const pathogenId of pathogenIds) {
    const pathways = await runCypher<Record<string, unknown>>(
      `
        MATCH (p:Pathogen {id: $pathogenId})-[r1:HARBORS]->(g:ResistanceGene)-[r2:CONFERS_RESISTANCE_TO]->(d:DrugClass)
        WHERE ${harborsWhereClause('r1', 'p')}
        WITH p, r1, g, r2, d
        ${PATHWAY_ORDER}
        LIMIT $limit
        OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)
        RETURN p, r1, g, r2, d, u, m, ${PATHWAY_KEY_COLUMNS}
      `,
      { ...params, pathogenId, limit: perPathogenLimit },
    )
    rows.push(...pathways.rows)
    elapsedMs += pathways.elapsed_ms
    truncated ||= distinctPathwayCount(pathways.rows) === perPathogenLimit
  }

  return { data: toGraphData(rows), truncated, elapsedMs }
}

type HarborsCountScope =
  | { kind: 'all' }
  | { kind: 'matching'; filters: QueryFilters }
  | { kind: 'plasmidBorne'; filters: QueryFilters }

async function harborsCount(
  nodeId: string,
  label: NodeLabel,
  scope: HarborsCountScope,
): Promise<number> {
  const conditions: string[] = []
  if (scope.kind !== 'all') {
    conditions.push(`(${HARBORS_FILTER})`)
  }
  if (scope.kind === 'plasmidBorne') {
    conditions.push(`(${ACTIVE_PLASMID_PREVALENCE}) > 0`)
  }
  const where = conditions.length === 0 ? '' : `WHERE ${conditions.join(' AND ')}`
  const params =
    scope.kind === 'all' ? { id: nodeId } : { id: nodeId, ...toQueryParams(scope.filters) }

  const result = await runCypher<CountRow>(
    `
      ${LABELED_NODE_MATCH[label]}-[r:HARBORS]-(m)
      WITH r, ${HARBORS_PATHOGEN} AS p
      ${where}
      RETURN count(r) AS count
    `,
    params,
  )

  return result.rows[0]?.count ?? 0
}

/** Loads a node with directional neighbor counts and total, matching, and plasmid HARBORS counts. */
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
      `${LABELED_NODE_MATCH[label]}-[r]->(m) RETURN type(r) AS type, count(r) AS count`,
      { id: nodeId },
    ),
    runCypher<NeighborCountRow>(
      `${LABELED_NODE_MATCH[label]}<-[r]-(m) RETURN type(r) AS type, count(r) AS count`,
      { id: nodeId },
    ),
    harborsCount(nodeId, label, { kind: 'all' }),
    harborsCount(nodeId, label, { kind: 'matching', filters }),
    harborsCount(nodeId, label, { kind: 'plasmidBorne', filters }),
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

/**
 * Loads a ranked, bounded pathogen–gene prevalence breakdown and its unbounded match
 * count. Other node labels are rejected because they have no direct HARBORS breakdown.
 */
export async function getPrevalenceBreakdown(
  nodeId: string,
  label: NodeLabel,
  filters: QueryFilters = DEFAULT_QUERY_FILTERS,
  limit = 25,
): Promise<PrevalenceBreakdown> {
  if (label !== 'ResistanceGene' && label !== 'Pathogen') {
    throw new Error('Prevalence breakdown is only available for pathogens and resistance genes')
  }

  const params = { id: nodeId, ...toQueryParams(filters) }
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
