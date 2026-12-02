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

  it('shows mechanisms when enabled', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project({
      showMechanisms: true,
    })

    expect(visibleNodes.has('m_efflux')).toBe(true)
    expect(visibleRels.has('u1')).toBe(true)
  })

  it('hides drug class edges and nodes when showDrugClasses is false', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project({
      showDrugClasses: false,
    })

    expect(visibleNodes.has('d_carb')).toBe(false)
    expect(visibleNodes.has('d_chromo')).toBe(false)
    expect(visibleRels.has('c1')).toBe(false)
    expect(visibleRels.has('h1')).toBe(true)
  })

  it('keeps only plasmid-borne HARBORS edges and prunes genes that lose all of them', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project({
      plasmidOnly: true,
      showMechanisms: true,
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

  it('preserves protected node IDs from every pruning rule', () => {
    const { nodes: visibleNodes, relationships: visibleRels } = project(
      { plasmidOnly: true, showDrugClasses: false },
      new Set(['g_chromo', 'd_chromo']),
    )

    expect(visibleNodes.has('g_chromo')).toBe(true)
    expect(visibleNodes.has('d_chromo')).toBe(true)
    expect(visibleNodes.has('d_carb')).toBe(false)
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

    const restored = project({ showMechanisms: true })
    expect(restored.nodes.size).toBe(nodeCount)
    expect(restored.relationships.size).toBe(relCount)
  })
})
