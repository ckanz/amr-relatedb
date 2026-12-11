import { describe, expect, it } from 'vitest'
import { DEFAULT_QUERY_FILTERS, LABEL_COLORS } from '../../types/amr'
import type { GraphNode, GraphRel, QueryFilters } from '../../types/amr'
import {
  DEFAULT_RELATIONSHIP_COLOR,
  HARBORS_COLOR,
  NON_PRIORITY_PATHOGEN_COLOR,
  PLASMID_HARBORS_COLOR,
  toHarborsPrevalence,
  toNvlNode,
  toNvlRelationship,
} from '../nvlStyling'
import { NODE_ICONS } from '../nodeIcons'

const filters = (overrides: Partial<QueryFilters> = {}): QueryFilters => ({
  ...DEFAULT_QUERY_FILTERS,
  ...overrides,
})

const priorityPathogen: GraphNode = {
  id: 'path_klebsiella_pneumoniae',
  label: 'Pathogen',
  properties: { name: 'Klebsiella pneumoniae', isPriority: true },
}

const nonPriorityPathogen: GraphNode = {
  id: 'path_escherichia_coli',
  label: 'Pathogen',
  properties: { name: 'Escherichia coli', isPriority: false },
}

const resistanceGene: GraphNode = {
  id: 'gene_aro3002312',
  label: 'ResistanceGene',
  properties: { name: 'ctxM-15' },
}

const harborsProperties: GraphRel['properties'] = {
  perfectPct: 11.5,
  perfectSource: 'NCBI WGS',
  perfectChromosomePct: 0.5,
  perfectPlasmidPct: 5.25,
  perfectWgsPct: 11.5,
  perfectGenomicIslandPct: 0,
  strictVariantPct: 12.5,
  strictVariantSource: 'NCBI WGS',
  strictVariantChromosomePct: 0.5,
  strictVariantPlasmidPct: 0,
  strictVariantWgsPct: 12.5,
  strictVariantGenomicIslandPct: 0,
}

const plasmidHarbors: GraphRel = {
  id: 'rel_harbors_1',
  from: priorityPathogen.id,
  to: resistanceGene.id,
  type: 'HARBORS',
  properties: harborsProperties,
}

const nonPlasmidHarbors: GraphRel = {
  id: 'rel_harbors_2',
  from: priorityPathogen.id,
  to: resistanceGene.id,
  type: 'HARBORS',
  properties: { ...harborsProperties, perfectPlasmidPct: 0 },
}

const confersResistance: GraphRel = {
  id: 'rel_confers_1',
  from: resistanceGene.id,
  to: 'drugclass_carbapenem',
  type: 'CONFERS_RESISTANCE',
  properties: {},
}

describe('toHarborsPrevalence', () => {
  it('maps the prevalence properties onto the typed edge shape', () => {
    expect(toHarborsPrevalence(plasmidHarbors)).toEqual({
      perfectPct: 11.5,
      perfectSource: 'NCBI WGS',
      perfectChromosomePct: 0.5,
      perfectPlasmidPct: 5.25,
      perfectWgsPct: 11.5,
      perfectGenomicIslandPct: 0,
      strictVariantPct: 12.5,
      strictVariantSource: 'NCBI WGS',
      strictVariantChromosomePct: 0.5,
      strictVariantPlasmidPct: 0,
      strictVariantWgsPct: 12.5,
      strictVariantGenomicIslandPct: 0,
    })
  })

  it('normalizes missing or non-numeric properties to null', () => {
    const rel: GraphRel = {
      id: 'rel_partial',
      from: 'a',
      to: 'b',
      type: 'HARBORS',
      properties: { perfectPct: '11.5', perfectSource: 42 },
    }

    expect(toHarborsPrevalence(rel)).toEqual({
      perfectPct: null,
      perfectSource: null,
      perfectChromosomePct: null,
      perfectPlasmidPct: null,
      perfectWgsPct: null,
      perfectGenomicIslandPct: null,
      strictVariantPct: null,
      strictVariantSource: null,
      strictVariantChromosomePct: null,
      strictVariantPlasmidPct: null,
      strictVariantWgsPct: null,
      strictVariantGenomicIslandPct: null,
    })
  })
})

describe('toNvlNode', () => {
  it('sizes and colors priority and non-priority pathogens like the canvas', () => {
    expect(toNvlNode(priorityPathogen)).toMatchObject({
      color: LABEL_COLORS.Pathogen,
      size: 38,
    })
    expect(toNvlNode(nonPriorityPathogen)).toMatchObject({
      color: NON_PRIORITY_PATHOGEN_COLOR,
      size: 28,
    })
  })

  it('sizes nodes by role so anchors dominate compact resistance-gene bridges', () => {
    const node = (label: GraphNode['label']): GraphNode => ({
      id: `${label}_1`,
      label,
      properties: {},
    })

    expect(toNvlNode(resistanceGene)).toMatchObject({
      color: LABEL_COLORS.ResistanceGene,
      size: 16,
    })
    expect(toNvlNode(node('DrugClass')).size).toBe(30)
    expect(toNvlNode(node('Mechanism')).size).toBe(24)
    expect(toNvlNode({ ...priorityPathogen, properties: { name: 'X' } }).size).toBe(38)
  })

  it('keeps compact sizes independent of node role', () => {
    const drugClass: GraphNode = {
      id: 'dc',
      label: 'DrugClass',
      properties: {},
    }
    const mechanism: GraphNode = {
      id: 'm',
      label: 'Mechanism',
      properties: {},
    }

    expect(toNvlNode(priorityPathogen, { compact: true }).size).toBe(15)
    expect(toNvlNode(drugClass, { compact: true }).size).toBe(15)
    expect(toNvlNode(mechanism, { compact: true }).size).toBe(15)
    expect(toNvlNode(nonPriorityPathogen, { compact: true }).size).toBe(10)
  })

  it('pins the node only when a pin position is provided', () => {
    expect(toNvlNode(priorityPathogen, { pinPosition: { x: -360, y: 0 } })).toMatchObject({
      x: -360,
      y: 0,
      pinned: true,
    })
    const unpinned = toNvlNode(priorityPathogen)
    expect('x' in unpinned).toBe(false)
    expect('y' in unpinned).toBe(false)
    expect('pinned' in unpinned).toBe(false)
  })

  it('falls back to the node id when the name property is not a string', () => {
    const unnamed: GraphNode = {
      id: 'gene_1',
      label: 'ResistanceGene',
      properties: {},
    }

    expect(toNvlNode(unnamed).caption).toBe('gene_1')
  })

  it('dims a node with alpha while preserving its role color', () => {
    expect(toNvlNode(priorityPathogen, { dimmed: true }).color).toBe('rgba(229, 57, 53, 0.5)')
    expect(toNvlNode(nonPriorityPathogen, { dimmed: true }).color).toBe(
      'rgba(239, 154, 154, 0.5)',
    )
    expect(toNvlNode(resistanceGene, { dimmed: true }).color).toBe('rgba(251, 140, 0, 0.5)')
  })

  it('marks only the selected node as selected', () => {
    expect(toNvlNode(priorityPathogen).selected).toBe(false)
    expect(toNvlNode(priorityPathogen, { selectedNodeId: priorityPathogen.id }).selected).toBe(true)
    expect(toNvlNode(priorityPathogen, { selectedNodeId: nonPriorityPathogen.id }).selected).toBe(
      false,
    )
  })

  it('omits the caption and shrinks the node in compact mode', () => {
    expect(toNvlNode(nonPriorityPathogen, { compact: true })).toEqual({
      id: nonPriorityPathogen.id,
      color: NON_PRIORITY_PATHOGEN_COLOR,
      icon: NODE_ICONS.Pathogen,
      size: 10,
      selected: false,
    })
    expect(toNvlNode(resistanceGene, { compact: true })).toEqual({
      id: resistanceGene.id,
      color: LABEL_COLORS.ResistanceGene,
      icon: NODE_ICONS.ResistanceGene,
      size: 15,
      selected: false,
    })
    expect('caption' in toNvlNode(resistanceGene, { compact: true })).toBe(false)
  })

  it('attaches a distinct black SVG data-URL icon per label', () => {
    const labelOf: Record<GraphNode['label'], string> = {
      Pathogen: NODE_ICONS.Pathogen,
      ResistanceGene: NODE_ICONS.ResistanceGene,
      DrugClass: NODE_ICONS.DrugClass,
      Mechanism: NODE_ICONS.Mechanism,
    }

    for (const [label, icon] of Object.entries(labelOf)) {
      const node = toNvlNode({ id: `${label}_1`, label: label as GraphNode['label'], properties: {} })
      expect(node.icon).toBe(icon)
      expect(icon.startsWith('data:image/svg+xml')).toBe(true)
      expect(decodeURIComponent(icon)).toContain('stroke="#000"')
    }

    expect(new Set(Object.values(labelOf)).size).toBe(4)
  })
})

describe('toNvlRelationship', () => {
  it('dims a relationship with alpha while keeping its color and width', () => {
    expect(toNvlRelationship(plasmidHarbors, filters(), { dimmed: true })).toMatchObject({
      color: 'rgba(142, 36, 170, 0.5)',
      width: 3,
    })
    expect(toNvlRelationship(nonPlasmidHarbors, filters(), { dimmed: true }).color).toBe(
      'rgba(96, 125, 139, 0.5)',
    )
  })

  it('renders plasmid-borne HARBORS edges in purple with a wider stroke', () => {
    expect(toNvlRelationship(plasmidHarbors, filters())).toMatchObject({
      color: PLASMID_HARBORS_COLOR,
      width: 3,
      caption: 'HARBORS (plasmid)',
    })
  })

  it('renders non-plasmid HARBORS edges with the harbors color', () => {
    expect(toNvlRelationship(nonPlasmidHarbors, filters())).toMatchObject({
      color: HARBORS_COLOR,
      width: 2,
      caption: 'HARBORS',
    })
  })

  it('respects the strict-variant filter when deciding plasmid-borne styling', () => {
    expect(
      toNvlRelationship(plasmidHarbors, filters({ includeStrictVariants: true })),
    ).toMatchObject({
      color: HARBORS_COLOR,
      width: 2,
      caption: 'HARBORS',
    })
  })

  it('renders every other relationship with the default color and width', () => {
    expect(toNvlRelationship(confersResistance, filters())).toMatchObject({
      color: DEFAULT_RELATIONSHIP_COLOR,
      width: 1,
      caption: 'CONFERS_RESISTANCE',
    })
  })

  it('omits captions and uses width 1 in compact mode without changing colors', () => {
    expect(toNvlRelationship(plasmidHarbors, filters(), { compact: true })).toEqual({
      id: plasmidHarbors.id,
      from: plasmidHarbors.from,
      to: plasmidHarbors.to,
      type: 'HARBORS',
      color: PLASMID_HARBORS_COLOR,
      width: 1,
    })
    expect(toNvlRelationship(confersResistance, filters(), { compact: true })).toEqual({
      id: confersResistance.id,
      from: confersResistance.from,
      to: confersResistance.to,
      type: 'CONFERS_RESISTANCE',
      color: DEFAULT_RELATIONSHIP_COLOR,
      width: 1,
    })
    expect('caption' in toNvlRelationship(plasmidHarbors, filters(), { compact: true })).toBe(false)
  })
})

describe('canvas-equivalent NVL objects', () => {
  it('produces byte-identical nodes and relationships to the pre-refactor canvas output', () => {
    const expectedNode = {
      id: 'path_klebsiella_pneumoniae',
      color: '#E53935',
      icon: NODE_ICONS.Pathogen,
      caption: 'Klebsiella pneumoniae',
      size: 38,
      selected: true,
    }
    const expectedPlasmidRelationship = {
      id: 'rel_harbors_1',
      from: 'path_klebsiella_pneumoniae',
      to: 'gene_aro3002312',
      type: 'HARBORS',
      caption: 'HARBORS (plasmid)',
      color: '#8E24AA',
      width: 3,
    }

    const node = toNvlNode(priorityPathogen, {
      selectedNodeId: priorityPathogen.id,
    })
    const relationship = toNvlRelationship(plasmidHarbors, filters())

    expect(node).toEqual(expectedNode)
    expect(JSON.stringify(node)).toBe(JSON.stringify(expectedNode))
    expect(relationship).toEqual(expectedPlasmidRelationship)
    expect(JSON.stringify(relationship)).toBe(JSON.stringify(expectedPlasmidRelationship))
  })

  it('produces byte-identical non-priority nodes and default relationships', () => {
    const expectedNode = {
      id: 'path_escherichia_coli',
      color: '#EF9A9A',
      icon: NODE_ICONS.Pathogen,
      caption: 'Escherichia coli',
      size: 28,
      selected: false,
    }
    const expectedRelationship = {
      id: 'rel_confers_1',
      from: 'gene_aro3002312',
      to: 'drugclass_carbapenem',
      type: 'CONFERS_RESISTANCE',
      caption: 'CONFERS_RESISTANCE',
      color: '#90A4AE',
      width: 1,
    }

    expect(toNvlNode(nonPriorityPathogen)).toEqual(expectedNode)
    expect(JSON.stringify(toNvlNode(nonPriorityPathogen))).toBe(JSON.stringify(expectedNode))
    expect(toNvlRelationship(confersResistance, filters())).toEqual(expectedRelationship)
    expect(JSON.stringify(toNvlRelationship(confersResistance, filters()))).toBe(
      JSON.stringify(expectedRelationship),
    )
  })
})
