import { describe, expect, it } from 'vitest'
import type { GraphData, RelateWireNode, RelateWireRelationship } from '../../types/amr'
import { mergeGraphData, toGraphData } from '../transform'

const pathogen: RelateWireNode = {
  id: 101,
  kind: 'node',
  labels: ['Entity', 'Pathogen'],
  properties: { id: 'path_klebsiella_pneumoniae', name: 'Klebsiella pneumoniae', isPriority: true },
}

const gene: RelateWireNode = {
  id: 202,
  kind: 'node',
  labels: ['ResistanceGene'],
  properties: { id: 'gene_aro3002312', name: 'KPC-2', aroAccession: 'ARO:3002312' },
}

const drugClass: RelateWireNode = {
  id: 303,
  kind: 'node',
  labels: ['DrugClass'],
  properties: { id: 'drug_carbapenem', name: 'carbapenem' },
}

const harbors: RelateWireRelationship = {
  id: 404,
  kind: 'relationship',
  type: 'HARBORS',
  start_node: 101,
  end_node: 202,
  properties: { perfectPct: 12.38 },
}

const confersResistance: RelateWireRelationship = {
  id: 505,
  kind: 'relationship',
  type: 'CONFERS_RESISTANCE_TO',
  start_node: 202,
  end_node: 303,
  properties: {},
}

describe('toGraphData', () => {
  it('maps internal relationship endpoints to domain IDs and preserves properties', () => {
    const result = toGraphData([{ r: harbors, g: gene, p: pathogen, scalar: 1 }])

    expect(result).toEqual({
      nodes: [
        {
          id: 'gene_aro3002312',
          label: 'ResistanceGene',
          properties: gene.properties,
        },
        {
          id: 'path_klebsiella_pneumoniae',
          label: 'Pathogen',
          properties: pathogen.properties,
        },
      ],
      rels: [
        {
          id: 'path_klebsiella_pneumoniae|HARBORS|gene_aro3002312',
          from: 'path_klebsiella_pneumoniae',
          to: 'gene_aro3002312',
          type: 'HARBORS',
          properties: { perfectPct: 12.38 },
        },
      ],
    })
  })

  it('walks nested objects and lists containing path-like values', () => {
    const result = toGraphData([
      {
        result: {
          paths: [[confersResistance, drugClass, { alias: gene }]],
        },
      },
    ])

    expect(result.nodes.map((node) => node.id)).toEqual(['drug_carbapenem', 'gene_aro3002312'])
    expect(result.rels).toEqual([
      {
        id: 'gene_aro3002312|CONFERS_RESISTANCE_TO|drug_carbapenem',
        from: 'gene_aro3002312',
        to: 'drug_carbapenem',
        type: 'CONFERS_RESISTANCE_TO',
        properties: {},
      },
    ])
  })

  it('deduplicates nodes and relationships by their domain-based IDs', () => {
    const duplicatePathogen = {
      ...pathogen,
      properties: { ...pathogen.properties, name: 'Duplicate name' },
    }
    const result = toGraphData([
      { p: pathogen, g: gene, r: harbors },
      { nested: [duplicatePathogen, gene, { ...harbors, id: 999 }] },
    ])

    expect(result.nodes).toHaveLength(2)
    expect(result.rels).toHaveLength(1)
    expect(result.nodes.find((node) => node.id === pathogen.properties.id)?.properties).toEqual(
      pathogen.properties,
    )
  })

  it('drops relationships when either endpoint is absent from the result', () => {
    const missingStart = { ...harbors, start_node: 999 }
    const missingEnd = { ...confersResistance, end_node: 999 }

    const result = toGraphData([{ p: pathogen, g: gene, missingStart, missingEnd }])

    expect(result.nodes).toHaveLength(2)
    expect(result.rels).toEqual([])
  })
})

describe('mergeGraphData', () => {
  it('unions graph data without duplicates and keeps existing entries', () => {
    const existingNode = {
      id: 'gene_aro3002312',
      label: 'ResistanceGene',
      properties: { name: 'Existing KPC-2' },
    } as const
    const incomingNode = {
      id: 'gene_aro3002312',
      label: 'ResistanceGene',
      properties: { name: 'Incoming KPC-2' },
    } as const
    const additionalNode = {
      id: 'drug_carbapenem',
      label: 'DrugClass',
      properties: { name: 'carbapenem' },
    } as const
    const existingRel = {
      id: 'gene_aro3002312|CONFERS_RESISTANCE_TO|drug_carbapenem',
      from: 'gene_aro3002312',
      to: 'drug_carbapenem',
      type: 'CONFERS_RESISTANCE_TO',
      properties: { source: 'existing' },
    }
    const incomingRel = { ...existingRel, properties: { source: 'incoming' } }
    const existing: GraphData = { nodes: [existingNode], rels: [existingRel] }
    const incoming: GraphData = {
      nodes: [incomingNode, additionalNode],
      rels: [incomingRel],
    }

    const result = mergeGraphData(existing, incoming)

    expect(result).toEqual({
      nodes: [existingNode, additionalNode],
      rels: [existingRel],
    })
    expect(existing).toEqual({ nodes: [existingNode], rels: [existingRel] })
    expect(incoming).toEqual({ nodes: [incomingNode, additionalNode], rels: [incomingRel] })
  })
})
