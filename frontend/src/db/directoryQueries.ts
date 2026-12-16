import type { QueryFilters } from '../types/amr'
import {
  activePlasmidPctExpr,
  activePrevalenceExpr,
  harborsWhereClause,
} from './cypherFragments'
import { toQueryParams } from './queryParams'
import { runCypher } from './relateClient'

/** Node labels available as directory dimensions. */
export type AtlasDimension = 'Pathogen' | 'DrugClass' | 'Mechanism'

/** Filter-dependent metrics and display metadata for one directory hub. */
export interface AtlasHubSummary {
  id: string
  name: string
  label: AtlasDimension
  isPriority: boolean
  geneCount: number
  plasmidBorneCount: number
  plasmidSharePct: number
}

interface AtlasHubRow {
  id: string
  name: string
  isPriority: boolean | null
  geneCount: number
  plasmidBorneCount: number
}

const ACTIVE_PREVALENCE = activePrevalenceExpr('h')
const MATCHING_HARBORS = harborsWhereClause('h', 'p')
const PLASMID_GENE = `CASE WHEN (${activePlasmidPctExpr('h')}) > 0 THEN g END`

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

/** Computes filter-dependent gene and plasmid metrics for every hub in a dimension. */
export async function getAtlasHubSummaries(
  dimension: AtlasDimension,
  filters: QueryFilters,
): Promise<AtlasHubSummary[]> {
  const result = await runCypher<AtlasHubRow>(DIRECTORY_QUERIES[dimension], toQueryParams(filters))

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
