import type { NodeLabel } from '../types/amr'

/**
 * Label-keyed `MATCH` clauses for the application's node labels. Keeping the label in a
 * fixed map prevents query builders from interpolating arbitrary identifiers into Cypher.
 */
export const LABELED_NODE_MATCH: Record<NodeLabel, string> = {
  Pathogen: 'MATCH (n:Pathogen {id: $id})',
  ResistanceGene: 'MATCH (n:ResistanceGene {id: $id})',
  DrugClass: 'MATCH (n:DrugClass {id: $id})',
  Mechanism: 'MATCH (n:Mechanism {id: $id})',
}

/**
 * Builds the `CASE` expression that selects perfect or strict-variant prevalence for an
 * active HARBORS relationship alias, based on the shared `$includeStrictVariants` flag.
 */
export function activePrevalenceExpr(relAlias: string): string {
  return `CASE WHEN $includeStrictVariants THEN ${relAlias}.strictVariantPct ELSE ${relAlias}.perfectPct END`
}

/**
 * Builds the `CASE` expression that selects perfect or strict-variant plasmid prevalence
 * for an active HARBORS relationship alias.
 */
export function activePlasmidPctExpr(relAlias: string): string {
  return `CASE WHEN $includeStrictVariants THEN ${relAlias}.strictVariantPlasmidPct ELSE ${relAlias}.perfectPlasmidPct END`
}

/**
 * Builds the shared HARBORS filter: priority-only pathogens plus the active prevalence
 * threshold. Callers prepend `WHERE`; the alias names keep it reusable across query shapes.
 */
export function harborsWhereClause(relAlias: string, pathogenAlias: string): string {
  return `($priorityOnly = false OR ${pathogenAlias}.isPriority = true)
    AND (${activePrevalenceExpr(relAlias)}) >= $minPrevalence`
}
