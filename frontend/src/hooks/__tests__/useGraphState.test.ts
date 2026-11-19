import { describe, expect, it } from 'vitest'
import type { GraphData, GraphNode, GraphRel } from '../../types/amr'
import {
  createInitialGraphState,
  graphStateReducer,
  type GraphState,
} from '../useGraphState'

const pathogen: GraphNode = {
  id: 'path_klebsiella_pneumoniae',
  label: 'Pathogen',
  properties: { name: 'Klebsiella pneumoniae', isPriority: true },
}

const gene: GraphNode = {
  id: 'gene_aro3002312',
  label: 'ResistanceGene',
  properties: { name: 'KPC-2' },
}

const relationship: GraphRel = {
  id: 'path_klebsiella_pneumoniae|HARBORS|gene_aro3002312',
  from: pathogen.id,
  to: gene.id,
  type: 'HARBORS',
  properties: { perfectPct: 12.38 },
}

function populatedState(): GraphState {
  return {
    nodes: new Map([[pathogen.id, pathogen]]),
    relationships: new Map(),
    selectedNodeId: pathogen.id,
  }
}

describe('useGraphState reducer', () => {
  it('replace swaps both maps and keeps a selection that still exists', () => {
    const data: GraphData = { nodes: [pathogen, gene], rels: [relationship] }

    const result = graphStateReducer(populatedState(), { type: 'replace', data })

    expect(result.nodes).toEqual(
      new Map([
        [pathogen.id, pathogen],
        [gene.id, gene],
      ]),
    )
    expect(result.relationships).toEqual(new Map([[relationship.id, relationship]]))
    expect(result.selectedNodeId).toBe(pathogen.id)
  })

  it('replace clears a selection that is no longer in the data', () => {
    const data: GraphData = { nodes: [gene], rels: [] }

    const result = graphStateReducer(populatedState(), { type: 'replace', data })

    expect(result.nodes).toEqual(new Map([[gene.id, gene]]))
    expect(result.selectedNodeId).toBeNull()
  })

  it('merge adds new entries without replacing existing entries or selection', () => {
    const incomingPathogen = {
      ...pathogen,
      properties: { name: 'Incoming name', isPriority: true },
    }
    const data: GraphData = { nodes: [incomingPathogen, gene], rels: [relationship] }

    const result = graphStateReducer(populatedState(), { type: 'merge', data })

    expect(result.nodes.size).toBe(2)
    expect(result.nodes.get(pathogen.id)).toBe(pathogen)
    expect(result.nodes.get(gene.id)).toBe(gene)
    expect(result.relationships.get(relationship.id)).toBe(relationship)
    expect(result.selectedNodeId).toBe(pathogen.id)
  })

  it('clear empties both maps and clears selection', () => {
    const result = graphStateReducer(populatedState(), { type: 'clear' })

    expect(result).toEqual(createInitialGraphState())
    expect(result.nodes.size).toBe(0)
    expect(result.relationships.size).toBe(0)
    expect(result.selectedNodeId).toBeNull()
  })

  it('updates the selected node independently', () => {
    const result = graphStateReducer(createInitialGraphState(), {
      type: 'select',
      nodeId: gene.id,
    })

    expect(result.selectedNodeId).toBe(gene.id)
  })
})
