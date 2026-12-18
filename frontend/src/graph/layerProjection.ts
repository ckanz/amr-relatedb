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
 * - Node-label flags (`showPathogens`, `showResistanceGenes`, `showDrugClasses`,
 *   `showMechanisms`) hide every node of that label; relationship flags
 *   (`showHarbors`, `showPlasmidBorne`, `showConfersResistance`, `showUsesMechanism`)
 *   hide edges of that type, with plasmid-borne `HARBORS` edges toggleable separately.
 * - `plasmidOnly` keeps only plasmid-borne `HARBORS` edges; `showPlasmidBorne: false`
 *   ("Chromosomal only") drops them.
 * - After the edge filters, a clean-up step hides what lost every link: resistance genes
 *   that had `HARBORS` edges but none survive (with their downstream edges), then drug
 *   classes or mechanisms that had edges but none survive. Pathogens are never pruned.
 * - An explicitly toggled-off node label always hides its nodes, including protected IDs
 *   (e.g. drug classes highlighted from the Antibiotics tab), so the legend stays truthful.
 * - Any ID in `protectedNodeIds` is otherwise never pruned by the clean-up step; edges
 *   whose endpoints are hidden disappear with them.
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
  const isProtected = (node: GraphNode) => protectedIds.has(node.id)

  const layerRelationships = [...relationships.values()].filter((rel) => {
    if (rel.type === 'CONFERS_RESISTANCE_TO') return displayOptions.showConfersResistance
    if (rel.type === 'USES_MECHANISM') return displayOptions.showUsesMechanism
    if (rel.type === 'HARBORS') {
      if (!displayOptions.showHarbors) return false
      const plasmidBorne = isPlasmidBorne(toHarborsPrevalence(rel), filters)
      if (displayOptions.plasmidOnly && !plasmidBorne) return false
      return displayOptions.showPlasmidBorne || !plasmidBorne
    }
    return true
  })

  const removedNodeIds = new Set<string>()

  const isLabelHidden = (node: GraphNode) => {
    switch (node.label) {
      case 'Pathogen':
        return !displayOptions.showPathogens
      case 'ResistanceGene':
        return !displayOptions.showResistanceGenes
      case 'DrugClass':
        return !displayOptions.showDrugClasses
      case 'Mechanism':
        return !displayOptions.showMechanisms
    }
  }
  for (const node of nodes.values()) {
    if (isLabelHidden(node)) removedNodeIds.add(node.id)
  }

  // Genes whose HARBORS edges were all filtered out no longer connect to any pathogen.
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
    if (node.label === 'DrugClass' || node.label === 'Mechanism') {
      const orphaned = rawRelationshipEndpoints.has(node.id) && !survivingEndpoints.has(node.id)
      if (orphaned) removedNodeIds.add(node.id)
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
