import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  DEFAULT_QUERY_FILTERS,
  type GraphDisplayOptions,
  type GraphNode,
  type GraphRel,
} from '../../types/amr'
import { projectVisibleGraph } from '../layerProjection'

const node = (id: string, label: GraphNode['label']): GraphNode => ({
  id,
  label,
  properties: { name: id },
})

const harbors = (id: string, from: string, to: string, plasmidPct: number): GraphRel => ({
  id,
  from,
  to,
  type: 'HARBORS',
  properties: {
    perfectPct: 10,
    perfectPlasmidPct: plasmidPct,
    strictVariantPlasmidPct: 0,
  },
})

const edge = (id: string, type: string, from: string, to: string): GraphRel => ({
  id,
  from,
  to,
  type,
  properties: {},
})

const nodes = new Map(
  [
    node('p1', 'Pathogen'),
    node('g_plasmid', 'ResistanceGene'),
    node('g_chromo', 'ResistanceGene'),
    node('g_lonely', 'ResistanceGene'),
    node('d_carb', 'DrugClass'),
    node('d_chromo', 'DrugClass'),
    node('m_efflux', 'Mechanism'),
    node('m_chromo', 'Mechanism'),
  ].map((n) => [n.id, n]),
)

const relationships = new Map(
  [
    harbors('h1', 'p1', 'g_plasmid', 5),
    harbors('h2', 'p1', 'g_chromo', 0),
    edge('c1', 'CONFERS_RESISTANCE_TO', 'g_plasmid', 'd_carb'),
    edge('c2', 'CONFERS_RESISTANCE_TO', 'g_chromo', 'd_chromo'),
    edge('u1', 'USES_MECHANISM', 'g_plasmid', 'm_efflux'),
    edge('u2', 'USES_MECHANISM', 'g_chromo', 'm_chromo'),
  ].map((r) => [r.id, r]),
)

const options = (overrides: Partial<GraphDisplayOptions> = {}): GraphDisplayOptions => ({
  ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
  ...overrides,
})

const project = (
  overrides: Partial<GraphDisplayOptions>,
  protectedNodeIds?: ReadonlySet<string> | ReadonlyArray<string>,
) =>
  projectVisibleGraph(
    nodes,
    relationships,
    DEFAULT_QUERY_FILTERS,
    options(overrides),
    protectedNodeIds,
  )

describe('projectVisibleGraph', () => {
  it('hides mechanisms by default while keeping drug classes', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project({})

    expect([...visibleNodes.keys()]).not.toContain('m_efflux')
    expect([...visibleNodes.keys()]).not.toContain('m_chromo')
    expect([...visibleNodes.keys()]).toContain('d_carb')
    expect([...visibleRels.keys()].sort()).toEqual(['c1', 'c2', 'h1', 'h2'])
  })

  it('shows mechanisms when enabled, with their edges as a separate toggle', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project({
      showMechanisms: true,
    })

    expect(visibleNodes.has('m_efflux')).toBe(true)
    // USES_MECHANISM is its own key entry, so the edges stay hidden until enabled too.
    expect(visibleRels.has('u1')).toBe(false)

    const withEdges = project({ showMechanisms: true, showUsesMechanism: true })
    expect(withEdges.relationships.has('u1')).toBe(true)
  })

  it('hides drug class nodes but keeps CONFERS_RESISTANCE_TO edges toggled separately', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project({
      showDrugClasses: false,
    })

    expect(visibleNodes.has('d_carb')).toBe(false)
    expect(visibleNodes.has('d_chromo')).toBe(false)
    // Edge visibility is its own key entry, so hiding the label no longer hides edges.
    expect(visibleRels.has('c1')).toBe(false)
    expect(visibleRels.has('h1')).toBe(true)

    const withEdges = project({ showDrugClasses: false, showConfersResistance: true })
    expect(withEdges.nodes.has('d_carb')).toBe(false)
    // The edges disappear with their hidden endpoints even when the flag is on.
    expect(withEdges.relationships.has('c1')).toBe(false)
  })

  it('hides each node label with its own flag, even for protected IDs', () => {
    const { nodes: visibleNodes, relationships: noPathogenRels } = project({
      showPathogens: false,
    })
    expect(visibleNodes.has('p1')).toBe(false)
    expect([...noPathogenRels.keys()].sort()).toEqual(['c1', 'c2'])

    const noGenes = project({ showResistanceGenes: false })
    expect(noGenes.nodes.has('g_plasmid')).toBe(false)
    expect(noGenes.relationships.has('h1')).toBe(false)
    expect(noGenes.nodes.has('p1')).toBe(true)

    // An explicit legend toggle wins over protection (e.g. a highlighted antibiotic).
    const protectedGenes = project({ showResistanceGenes: false }, ['g_chromo'])
    expect(protectedGenes.nodes.has('g_chromo')).toBe(false)
    const protectedDrugs = project({ showDrugClasses: false }, ['d_carb'])
    expect(protectedDrugs.nodes.has('d_carb')).toBe(false)
  })

  it('hides HARBORS edges and plasmid-borne HARBORS edges independently', () => {
    const noHarbors = project({ showHarbors: false })
    expect(noHarbors.relationships.has('h1')).toBe(false)
    expect(noHarbors.relationships.has('h2')).toBe(false)
    expect(noHarbors.nodes.has('p1')).toBe(true)
    expect(noHarbors.nodes.has('g_plasmid')).toBe(true)

    const noPlasmid = project({ showPlasmidBorne: false })
    expect(noPlasmid.relationships.has('h1')).toBe(false)
    expect(noPlasmid.relationships.has('h2')).toBe(true)

    const noPlasmidSpreadable = project({ showPlasmidBorne: false, plasmidOnly: true })
    expect(noPlasmidSpreadable.relationships.has('h1')).toBe(false)
    expect(noPlasmidSpreadable.relationships.has('h2')).toBe(false)
  })

  it('shows only chromosomal HARBORS edges for the "Chromosomal only" legend filter', () => {
    const chromosomal = project({ showPlasmidBorne: false, plasmidOnly: false })

    expect(chromosomal.relationships.has('h1')).toBe(false)
    expect(chromosomal.relationships.has('h2')).toBe(true)
    expect(chromosomal.nodes.has('g_chromo')).toBe(true)
  })

  it('shows USES_MECHANISM edges only when the mechanism nodes are visible too', () => {
    const both = project({ showMechanisms: true, showUsesMechanism: true })
    expect(both.relationships.has('u1')).toBe(true)

    // The edges are pruned with their hidden endpoints when mechanisms stay hidden.
    const edgesOnly = project({ showUsesMechanism: true })
    expect(edgesOnly.relationships.has('u1')).toBe(false)
  })

  it('keeps only plasmid-borne HARBORS edges and prunes genes that lose all of them', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project({
      plasmidOnly: true,
      showMechanisms: true,
      showUsesMechanism: true,
    })

    expect([...visibleRels.keys()].sort()).toEqual(['c1', 'h1', 'u1'])
    expect([...visibleNodes.keys()].sort()).toEqual([
      'd_carb',
      'g_lonely',
      'g_plasmid',
      'm_efflux',
      'p1',
    ])
  })

  it('respects the strict-variant mode when judging plasmid-borne edges', () => {
    const { relationships: visibleRels } = projectVisibleGraph(
      nodes,
      relationships,
      { ...DEFAULT_QUERY_FILTERS, includeStrictVariants: true },
      options({ plasmidOnly: true }),
    )

    expect([...visibleRels.keys()]).toEqual([])
  })

  it('keeps genes that never had HARBORS edges in the raw graph', () => {
    const { nodes: visibleNodes } = project({ plasmidOnly: true })

    expect(visibleNodes.has('g_lonely')).toBe(true)
  })

  it('always preserves pathogens even when every HARBORS edge is hidden', () => {
    const { nodes: visibleNodes } = projectVisibleGraph(
      nodes,
      relationships,
      { ...DEFAULT_QUERY_FILTERS, includeStrictVariants: true },
      options({ plasmidOnly: true }),
    )

    expect(visibleNodes.has('p1')).toBe(true)
  })

  it('preserves protected node IDs from indirect pruning rules', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project(
      { plasmidOnly: true },
      new Set(['g_chromo', 'd_chromo']),
    )

    expect(visibleNodes.has('g_chromo')).toBe(true)
    expect(visibleNodes.has('d_chromo')).toBe(true)
    expect(visibleRels.has('h2')).toBe(false)
  })

  it('accepts protected IDs as an array', () => {
    const { nodes: visibleNodes } = project({ plasmidOnly: true }, ['g_chromo'])

    expect(visibleNodes.has('g_chromo')).toBe(true)
  })

  it('does not mutate inputs and restores hidden elements when a layer is re-enabled', () => {
    const nodeCount = nodes.size
    const relCount = relationships.size

    const hidden = project({ plasmidOnly: true, showDrugClasses: false })
    expect(hidden.nodes.size).toBeLessThan(nodeCount)
    expect(nodes.size).toBe(nodeCount)
    expect(relationships.size).toBe(relCount)

    const restored = project({ showMechanisms: true, showUsesMechanism: true })
    expect(restored.nodes.size).toBe(nodeCount)
    expect(restored.relationships.size).toBe(relCount)
  })
})
