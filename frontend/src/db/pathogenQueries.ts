import type { GraphData, QueryFilters } from '../types/amr'
import type { GraphQueryResult } from '../types/graphQuery'
import { activePrevalenceExpr, harborsWhereClause } from './cypherFragments'
import { UNLIMITED_ROWS } from './queryLimits'
import { toQueryParams } from './queryParams'
import { runCypher } from './relateClient'
import { compareIds, compareNames } from './sorting'
import { mergeGraphData, toGraphData } from './transform'

/**
 * Resistance genes loaded per pathogen at the smallest (100) node tier. Larger numeric
 * tiers scale it proportionally (`maxNodes / 100`); the Max tier removes the bound.
 */
export const DEFAULT_GENES_PER_PATHOGEN = 20

/** Fewest genes any pathogen keeps when a comparison splits the tier budget. */
const MIN_GENES_PER_PATHOGEN = 10

/** Most pathogens a focus or comparison query accepts. */
const MAX_FOCUS_PATHOGENS = 6

/** Preferred landing pathogen, used whenever it has genes matching the active filters. */
const PREFERRED_LANDING_PATHOGEN_ID = 'path_klebsiella_pneumoniae'

/** Identity of the pathogen the app should open on. */
export interface LandingPathogen {
  id: string
  name: string
}

interface LandingRow {
  id: string
  name: string
  matchCount: number
}

interface PathogenNodeRow {
  p: unknown
}

interface GeneIdRow {
  geneId: string
}

/**
 * Total gene budget for a filter tier: `DEFAULT_GENES_PER_PATHOGEN` at the 100 tier,
 * scaling linearly with `filters.maxNodes`, and unbounded for the Max tier.
 */
function tierGeneBudget(filters: QueryFilters): number {
  if (filters.maxNodes === 'max') {
    return UNLIMITED_ROWS
  }
  return Math.round((DEFAULT_GENES_PER_PATHOGEN * filters.maxNodes) / 100)
}

/**
 * Resolves the per-pathogen gene budget: `Math.max(10, Math.floor(limit / pathogenCount))`
 * where `limit` is the tier budget (20 for one pathogen at the 100 tier). An explicit
 * `override` replaces the computed budget outright.
 */
export function perPathogenGeneBudget(
  filters: QueryFilters,
  pathogenCount: number,
  override?: number,
): number {
  if (override !== undefined) {
    return override
  }
  return Math.max(
    MIN_GENES_PER_PATHOGEN,
    Math.floor(tierGeneBudget(filters) / Math.max(1, pathogenCount)),
  )
}

/**
 * Picks the pathogen the app should open on: `path_klebsiella_pneumoniae` when it has at
 * least one HARBORS edge matching `filters`, otherwise the pathogen with the most matching
 * edges (ties by name, then ID, so zero-match catalogs fall back to the first alphabetically).
 * Returns `null` only when the database holds no pathogens.
 */
export async function getDefaultLandingPathogen(
  filters: QueryFilters,
): Promise<LandingPathogen | null> {
  const result = await runCypher<LandingRow>(
    `
      MATCH (p:Pathogen)
      OPTIONAL MATCH (p)-[h:HARBORS]->(g:ResistanceGene)
      WHERE ${harborsWhereClause('h', 'p')}
      RETURN p.id AS id, p.name AS name, count(h) AS matchCount
    `,
    toQueryParams(filters),
  )

  const preferred = result.rows.find(
    (row) => row.id === PREFERRED_LANDING_PATHOGEN_ID && row.matchCount > 0,
  )
  if (preferred !== undefined) {
    return { id: preferred.id, name: preferred.name }
  }

  const [best] = [...result.rows].sort(
    (a, b) => b.matchCount - a.matchCount || compareNames(a.name, b.name) || compareIds(a.id, b.id),
  )
  return best === undefined ? null : { id: best.id, name: best.name }
}

/**
 * Loads a focused or comparative pathogen subgraph for 1..6 pathogens, using four steps so
 * every shape stays simple and bounded:
 *
 * 1. `MATCH (p:Pathogen) WHERE p.id IN $pathogenIds` loads every selected pathogen, even
 *    those with zero HARBORS edges matching `filters`.
 * 2. Per pathogen, `MATCH (p)-[h:HARBORS]->(g:ResistanceGene) WHERE <harborsWhereClause>`
 *    ordered by active prevalence DESC, `g.name` ASC, `g.id` ASC with `LIMIT $limit`, and
 *    only then `OPTIONAL MATCH (g)-[c:CONFERS_RESISTANCE_TO]->(d:DrugClass)` and
 *    `OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)`, so DrugClass and Mechanism
 *    nodes are loaded for instant layer toggles without row-explosion truncation.
 * 3. With 2+ pathogens, `MATCH (p:Pathogen)-[h:HARBORS]->(g:ResistanceGene)` restricted to
 *    `p.id IN $pathogenIds AND g.id IN $geneIds` and the same filter, adding every bridge
 *    between a selected pathogen and an already returned gene.
 *
 * The result is `truncated` when any pathogen saturated its gene budget.
 */
export async function getPathogenFocusSubgraph(
  pathogenIds: string[],
  filters: QueryFilters,
  perPathogenGeneLimit?: number,
): Promise<GraphQueryResult> {
  const ids = [...new Set(pathogenIds)]
  if (ids.length < 1 || ids.length > MAX_FOCUS_PATHOGENS) {
    throw new RangeError(`Select between 1 and ${MAX_FOCUS_PATHOGENS} pathogens`)
  }

  const params = toQueryParams(filters)
  const limit = perPathogenGeneBudget(filters, ids.length, perPathogenGeneLimit)

  const pathogens = await runCypher<PathogenNodeRow>(
    `MATCH (p:Pathogen) WHERE p.id IN $pathogenIds RETURN p`,
    { pathogenIds: ids },
  )
  const pathogenData = toGraphData(pathogens.rows)
  const missing = ids.filter((id) => !pathogenData.nodes.some((node) => node.id === id))
  if (missing.length > 0) {
    throw new Error(`Pathogen not found: ${missing.join(', ')}`)
  }

  let data: GraphData = pathogenData
  let elapsedMs = pathogens.elapsed_ms
  let truncated = false
  const geneIds = new Set<string>()

  for (const pathogenId of ids) {
    const genes = await runCypher<Record<string, unknown> & GeneIdRow>(
      `
        MATCH (p:Pathogen {id: $pathogenId})-[h:HARBORS]->(g:ResistanceGene)
        WHERE ${harborsWhereClause('h', 'p')}
        WITH p, h, g
        ORDER BY (${activePrevalenceExpr('h')}) DESC, g.name ASC, g.id ASC
        LIMIT $limit
        OPTIONAL MATCH (g)-[c:CONFERS_RESISTANCE_TO]->(d:DrugClass)
        OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)
        RETURN p, h, g, c, d, u, m, g.id AS geneId
      `,
      { ...params, pathogenId, limit },
    )
    const pathogenGeneIds = new Set(genes.rows.map((row) => row.geneId))
    for (const geneId of pathogenGeneIds) geneIds.add(geneId)
    truncated ||= pathogenGeneIds.size === limit
    elapsedMs += genes.elapsed_ms
    data = mergeGraphData(data, toGraphData(genes.rows))
  }

  if (ids.length > 1 && geneIds.size > 0) {
    const bridges = await runCypher<Record<string, unknown>>(
      `
        MATCH (p:Pathogen)-[h:HARBORS]->(g:ResistanceGene)
        WHERE p.id IN $pathogenIds AND g.id IN $geneIds
          AND ${harborsWhereClause('h', 'p')}
        RETURN p, h, g
        ORDER BY p.name ASC, g.name ASC, g.id ASC
      `,
      { ...params, pathogenIds: ids, geneIds: [...geneIds] },
    )
    elapsedMs += bridges.elapsed_ms
    data = mergeGraphData(data, toGraphData(bridges.rows))
  }

  return { data, truncated, elapsedMs }
}
