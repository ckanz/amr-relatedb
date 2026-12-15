import type { GraphData, QueryFilters } from '../types/amr'
import type { GraphQueryResult } from '../types/graphQuery'
import {
  activePlasmidPctExpr,
  activePrevalenceExpr,
  harborsWhereClause,
} from './cypherFragments'
import { UNLIMITED_ROWS } from './queryLimits'
import { toQueryParams } from './queryParams'
import { runCypher } from './relateClient'
import { mergeGraphData, toGraphData } from './transform'

interface DrugClassNodeRow {
  d: unknown
}

const DEFAULT_GENES_PER_DRUG_CLASS = 20
const MIN_GENES_PER_DRUG_CLASS = 10

function geneBudget(
  filters: QueryFilters,
  drugClassCount: number,
  override?: number,
): number {
  if (override !== undefined) return override
  if (filters.maxNodes === 'max') return UNLIMITED_ROWS
  const tierBudget = Math.round((DEFAULT_GENES_PER_DRUG_CLASS * filters.maxNodes) / 100)
  return Math.max(MIN_GENES_PER_DRUG_CLASS, Math.floor(tierBudget / drugClassCount))
}

interface SelectedGeneRow extends Record<string, unknown> {
  geneId: string
}

/** Connected resistome counts used to rank antibiotics in the explorer directory. */
export interface DrugClassDirectoryEntry {
  /** Stable drug-class node ID. */
  id: string
  /** Official CARD drug-class name. */
  name: string
  /** Distinct resistance genes with a HARBORS pathway matching the active filters. */
  geneCount: number
  /** Distinct pathogens carrying those matching genes. */
  pathogenCount: number
  /** Distinct matching genes with plasmid-borne prevalence in the active criteria. */
  plasmidBorneCount: number
}

/** Lists every CARD drug class with filter-dependent gene, pathogen, and plasmid counts. */
export async function getDrugClassDirectory(
  filters: QueryFilters,
): Promise<DrugClassDirectoryEntry[]> {
  const result = await runCypher<DrugClassDirectoryEntry>(
    `
      MATCH (d:DrugClass)
      OPTIONAL MATCH (d)<-[:CONFERS_RESISTANCE_TO]-(g:ResistanceGene)<-[h:HARBORS]-(p:Pathogen)
      WHERE ${harborsWhereClause('h', 'p')}
      WITH d, count(DISTINCT g) AS geneCount, count(DISTINCT p) AS pathogenCount,
           count(DISTINCT CASE WHEN (${activePlasmidPctExpr('h')}) > 0 THEN g END) AS plasmidBorneCount
      RETURN d.id AS id, d.name AS name, geneCount, pathogenCount, plasmidBorneCount
    `,
    toQueryParams(filters),
  )
  return result.rows
}

/**
 * Loads a focused or comparative antibiotic subgraph. Each selected drug class keeps its
 * highest-ranked matching genes, then a second pathway query restores every connected
 * pathogen and every shared selected-class bridge for those genes. Mechanisms are attached
 * only after gene selection, so they cannot consume the per-class budget.
 *
 * Selected drug classes remain in the result even when no HARBORS pathway matches the
 * filters. There is no cap on the number of classes that can be compared.
 */
export async function getDrugClassFocusSubgraph(
  drugClassIds: string[],
  filters: QueryFilters,
  perDrugClassGeneLimit?: number,
): Promise<GraphQueryResult> {
  const ids = [...new Set(drugClassIds)]
  if (ids.length === 0) {
    throw new RangeError('Select at least 1 drug class')
  }

  const params = toQueryParams(filters)
  const limit = geneBudget(filters, ids.length, perDrugClassGeneLimit)
  const selected = await runCypher<DrugClassNodeRow>(
    'MATCH (d:DrugClass) WHERE d.id IN $drugClassIds RETURN d',
    { drugClassIds: ids },
  )
  let data: GraphData = toGraphData(selected.rows)
  const missing = ids.filter((id) => !data.nodes.some((node) => node.id === id))
  if (missing.length > 0) {
    throw new Error(`Drug class not found: ${missing.join(', ')}`)
  }

  let elapsedMs = selected.elapsed_ms
  let truncated = false
  const geneIds = new Set<string>()

  for (const drugClassId of ids) {
    const genes = await runCypher<SelectedGeneRow>(
      `
        MATCH (d:DrugClass {id: $drugClassId})<-[c:CONFERS_RESISTANCE_TO]-(g:ResistanceGene)<-[h:HARBORS]-(p:Pathogen)
        WHERE ${harborsWhereClause('h', 'p')}
        WITH d, c, g, count(DISTINCT p) AS pathogenCount,
             max(${activePrevalenceExpr('h')}) AS topPrevalence
        ORDER BY pathogenCount DESC, topPrevalence DESC, g.name ASC, g.id ASC
        LIMIT $limit
        RETURN d, c, g, g.id AS geneId
      `,
      { ...params, drugClassId, limit },
    )
    truncated ||= genes.rows.length === limit
    elapsedMs += genes.elapsed_ms
    for (const row of genes.rows) geneIds.add(row.geneId)
    data = mergeGraphData(data, toGraphData(genes.rows))
  }

  if (geneIds.size > 0) {
    const pathways = await runCypher<Record<string, unknown>>(
      `
        MATCH (p:Pathogen)-[h:HARBORS]->(g:ResistanceGene)-[c:CONFERS_RESISTANCE_TO]->(d:DrugClass)
        WHERE d.id IN $drugClassIds AND g.id IN $geneIds
          AND ${harborsWhereClause('h', 'p')}
        WITH p, h, g, c, d
        ORDER BY (${activePrevalenceExpr('h')}) DESC, p.name ASC, g.name ASC, d.name ASC
        OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)
        RETURN p, h, g, c, d, u, m
      `,
      { ...params, drugClassIds: ids, geneIds: [...geneIds].sort() },
    )
    elapsedMs += pathways.elapsed_ms
    data = mergeGraphData(data, toGraphData(pathways.rows))
  }

  return { data, truncated, elapsedMs }
}
