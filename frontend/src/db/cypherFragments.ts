import type { GraphData, NodeLabel, RelateWireNode } from '../types/amr'
import { runCypher } from './relateClient'
import { toGraphData } from './transform'

interface HubNodeRow {
  n: RelateWireNode
}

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

/**
 * Loads a single hub node by ID for its label. Throws when the node does not exist so
 * callers can distinguish a missing endpoint from an empty neighborhood.
 */
export async function fetchHubNodeGraph(
  nodeId: string,
  label: NodeLabel,
): Promise<{ data: GraphData; elapsedMs: number }> {
  const result = await runCypher<HubNodeRow>(`${LABELED_NODE_MATCH[label]} RETURN n`, {
    id: nodeId,
  })
  const data = toGraphData(result.rows)
  if (data.nodes.length === 0) {
    throw new Error(`Hub not found: ${label} ${nodeId}`)
  }

  return { data, elapsedMs: result.elapsed_ms }
}
