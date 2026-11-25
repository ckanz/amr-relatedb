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
  perfectPct: 12.38,
  perfectSource: 'NCBI WGS',
  perfectChromosomePct: 0.65,
  perfectPlasmidPct: 5.66,
  perfectWgsPct: 12.38,
  perfectGenomicIslandPct: 0,
  strictVariantPct: 12.41,
  strictVariantSource: 'NCBI WGS',
  strictVariantChromosomePct: 0.65,
  strictVariantPlasmidPct: 0,
  strictVariantWgsPct: 12.41,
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
      perfectPct: 12.38,
      perfectSource: 'NCBI WGS',
      perfectChromosomePct: 0.65,
      perfectPlasmidPct: 5.66,
      perfectWgsPct: 12.38,
      perfectGenomicIslandPct: 0,
      strictVariantPct: 12.41,
      strictVariantSource: 'NCBI WGS',
      strictVariantChromosomePct: 0.65,
      strictVariantPlasmidPct: 0,
      strictVariantWgsPct: 12.41,
      strictVariantGenomicIslandPct: 0,
    })
  })

  it('normalizes missing or non-numeric properties to null', () => {
    const rel: GraphRel = {
      id: 'rel_partial',
      from: 'a',
      to: 'b',
      type: 'HARBORS',
      properties: { perfectPct: '12.38', perfectSource: 42 },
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
      size: 26,
    })
    expect(toNvlNode(nonPriorityPathogen)).toMatchObject({
      color: NON_PRIORITY_PATHOGEN_COLOR,
      size: 18,
    })
  })

  it('does not treat non-priority styling as limited to pathogens', () => {
    expect(toNvlNode(resistanceGene)).toMatchObject({
      color: LABEL_COLORS.ResistanceGene,
      size: 26,
    })
  })

  it('falls back to the node id when the name property is not a string', () => {
    const unnamed: GraphNode = { id: 'gene_1', label: 'ResistanceGene', properties: {} }

    expect(toNvlNode(unnamed).caption).toBe('gene_1')
  })

  it('marks only the selected node as selected', () => {
    expect(toNvlNode(priorityPathogen).selected).toBe(false)
    expect(
      toNvlNode(priorityPathogen, { selectedNodeId: priorityPathogen.id }).selected,
    ).toBe(true)
    expect(
      toNvlNode(priorityPathogen, { selectedNodeId: nonPriorityPathogen.id }).selected,
    ).toBe(false)
  })

  it('omits the caption and shrinks the node in compact mode', () => {
    expect(toNvlNode(nonPriorityPathogen, { compact: true })).toEqual({
      id: nonPriorityPathogen.id,
      color: NON_PRIORITY_PATHOGEN_COLOR,
      size: 10,
      selected: false,
    })
    expect(toNvlNode(resistanceGene, { compact: true })).toEqual({
      id: resistanceGene.id,
      color: LABEL_COLORS.ResistanceGene,
      size: 15,
      selected: false,
    })
    expect('caption' in toNvlNode(resistanceGene, { compact: true })).toBe(false)
  })
})

describe('toNvlRelationship', () => {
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
    expect('caption' in toNvlRelationship(plasmidHarbors, filters(), { compact: true })).toBe(
      false,
    )
  })
})

describe('canvas-equivalent NVL objects', () => {
  it('produces byte-identical nodes and relationships to the pre-refactor canvas output', () => {
    const expectedNode = {
      id: 'path_klebsiella_pneumoniae',
      color: '#E53935',
      caption: 'Klebsiella pneumoniae',
      size: 26,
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

    const node = toNvlNode(priorityPathogen, { selectedNodeId: priorityPathogen.id })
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
      caption: 'Escherichia coli',
      size: 18,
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
