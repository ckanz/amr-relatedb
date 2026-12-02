import { isPlasmidBorne } from '../db/filters'
import type { GraphDisplayOptions, GraphNode, GraphRel, QueryFilters } from '../types/amr'
import { toHarborsPrevalence } from './nvlStyling'

/** Visible subset of a graph after applying display-layer toggles. */
export interface ProjectedGraph {
  nodes: Map<string, GraphNode>
  relationships: Map<string, GraphRel>
}

function labeledEndpointIds(
  relationships: Iterable<GraphRel>,
  label: (id: string) => string | undefined,
  target: string,
): Set<string> {
  const ids = new Set<string>()
  for (const rel of relationships) {
    if (label(rel.from) === target) ids.add(rel.from)
    if (label(rel.to) === target) ids.add(rel.to)
  }
  return ids
}

/**
 * Projects the loaded graph onto the layers selected in `displayOptions` without mutating
 * its inputs, so re-enabling a layer restores hidden elements from the original maps.
 *
 * - `showDrugClasses: false` hides `CONFERS_RESISTANCE_TO` edges and `:DrugClass` nodes;
 *   `showMechanisms: false` hides `USES_MECHANISM` edges and `:Mechanism` nodes.
 * - `plasmidOnly` keeps only plasmid-borne `HARBORS` edges, then prunes resistance genes
 *   that had `HARBORS` edges but none survive (with their downstream edges), and drug
 *   classes or mechanisms left orphaned.
 * - `:Pathogen` nodes and any ID in `protectedNodeIds` are never pruned.
 */
export function projectVisibleGraph(
  nodes: ReadonlyMap<string, GraphNode>,
  relationships: ReadonlyMap<string, GraphRel>,
  filters: QueryFilters,
  displayOptions: GraphDisplayOptions,
  protectedNodeIds: ReadonlySet<string> | ReadonlyArray<string> = [],
): ProjectedGraph {
  const protectedIds = new Set(protectedNodeIds)
  const labelOf = (id: string) => nodes.get(id)?.label
  const isProtected = (node: GraphNode) => node.label === 'Pathogen' || protectedIds.has(node.id)

  const layerRelationships = [...relationships.values()].filter((rel) => {
    if (rel.type === 'CONFERS_RESISTANCE_TO') return displayOptions.showDrugClasses
    if (rel.type === 'USES_MECHANISM') return displayOptions.showMechanisms
    if (rel.type === 'HARBORS' && displayOptions.plasmidOnly) {
      return isPlasmidBorne(toHarborsPrevalence(rel), filters)
    }
    return true
  })

  const removedNodeIds = new Set<string>()

  if (displayOptions.plasmidOnly) {
    const genesWithHarbors = labeledEndpointIds(
      [...relationships.values()].filter((rel) => rel.type === 'HARBORS'),
      labelOf,
      'ResistanceGene',
    )
    const genesWithSurvivingHarbors = labeledEndpointIds(
      layerRelationships.filter((rel) => rel.type === 'HARBORS'),
      labelOf,
      'ResistanceGene',
    )
    for (const id of genesWithHarbors) {
      const node = nodes.get(id)
      if (node && !genesWithSurvivingHarbors.has(id) && !isProtected(node)) {
        removedNodeIds.add(id)
      }
    }
  }

  const withoutRemovedGenes = layerRelationships.filter(
    (rel) => !removedNodeIds.has(rel.from) && !removedNodeIds.has(rel.to),
  )

  const rawRelationshipEndpoints = new Set<string>()
  for (const rel of relationships.values()) {
    rawRelationshipEndpoints.add(rel.from)
    rawRelationshipEndpoints.add(rel.to)
  }
  const survivingEndpoints = new Set<string>()
  for (const rel of withoutRemovedGenes) {
    survivingEndpoints.add(rel.from)
    survivingEndpoints.add(rel.to)
  }

  for (const node of nodes.values()) {
    if (isProtected(node)) continue
    if (node.label === 'DrugClass') {
      const orphaned =
        displayOptions.plasmidOnly &&
        rawRelationshipEndpoints.has(node.id) &&
        !survivingEndpoints.has(node.id)
      if (!displayOptions.showDrugClasses || orphaned) removedNodeIds.add(node.id)
    } else if (node.label === 'Mechanism') {
      const orphaned =
        displayOptions.plasmidOnly &&
        rawRelationshipEndpoints.has(node.id) &&
        !survivingEndpoints.has(node.id)
      if (!displayOptions.showMechanisms || orphaned) removedNodeIds.add(node.id)
    }
  }

  const visibleNodes = new Map<string, GraphNode>()
  for (const [id, node] of nodes) {
    if (!removedNodeIds.has(id)) visibleNodes.set(id, node)
  }

  const visibleRelationships = new Map<string, GraphRel>()
  for (const rel of withoutRemovedGenes) {
    if (!removedNodeIds.has(rel.from) && !removedNodeIds.has(rel.to)) {
      visibleRelationships.set(rel.id, rel)
    }
  }

  return { nodes: visibleNodes, relationships: visibleRelationships }
}
