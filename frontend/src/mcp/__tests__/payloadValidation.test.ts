import { describe, expect, it } from 'vitest'
import {
  isNodeDetails,
  isPrevalenceBreakdown,
  parseDisplayOptions,
  parseFilters,
  parseGraph,
  parseLayout,
  parseProtectedNodeIds,
  parseToolResult,
  toolErrorMessage,
} from '../payloadValidation'

const node = { id: 'p1', label: 'Pathogen', properties: { name: 'K. pneumoniae' } }
const gene = { id: 'g1', label: 'ResistanceGene', properties: {} }
const rel = { id: 'r1', from: 'p1', to: 'g1', type: 'HARBORS', properties: {} }
const graph = { nodes: [node, gene], rels: [rel] }

describe('parseGraph', () => {
  it('accepts a well-formed graph', () => {
    expect(parseGraph(graph)).toEqual(graph)
  })

  it.each([
    ['non-record', 'nope'],
    ['missing rels', { nodes: [node] }],
    ['unknown label', { nodes: [{ ...node, label: 'Virus' }], rels: [] }],
    ['non-record properties', { nodes: [{ ...node, properties: 'x' }], rels: [] }],
    ['malformed rel', { nodes: [node], rels: [{ ...rel, from: 1 }] }],
  ])('rejects %s', (_name, value) => {
    expect(parseGraph(value)).toBeNull()
  })
})

describe('parseFilters', () => {
  it('copies only recognized, correctly typed fields', () => {
    expect(
      parseFilters({
        priorityOnly: true,
        minPrevalence: 5,
        includeStrictVariants: 'yes',
        maxNodes: 999,
      }),
    ).toEqual({ priorityOnly: true, minPrevalence: 5 })
  })

  it('drops non-finite prevalence and non-record input', () => {
    expect(parseFilters({ minPrevalence: Number.NaN })).toEqual({})
    expect(parseFilters(null)).toEqual({})
  })
})

describe('parseLayout', () => {
  it.each(['forceDirected', 'hierarchical', 'circular'])('accepts %s', (layout) => {
    expect(parseLayout(layout)).toBe(layout)
  })

  it.each([['radial'], [1], [null], [undefined], [{}]])('drops %j', (value) => {
    expect(parseLayout(value)).toBeUndefined()
  })
})

describe('parseDisplayOptions', () => {
  it('copies recognized boolean toggles only', () => {
    expect(
      parseDisplayOptions({
        showPathogens: false,
        showResistanceGenes: true,
        showDrugClasses: false,
        showMechanisms: true,
        showHarbors: false,
        showPlasmidBorne: true,
        showConfersResistance: false,
        showUsesMechanism: true,
        plasmidOnly: true,
        extra: true,
      }),
    ).toEqual({
      showPathogens: false,
      showResistanceGenes: true,
      showDrugClasses: false,
      showMechanisms: true,
      showHarbors: false,
      showPlasmidBorne: true,
      showConfersResistance: false,
      showUsesMechanism: true,
      plasmidOnly: true,
    })
  })

  it('keeps valid entries from partial payloads and drops wrongly typed ones', () => {
    expect(
      parseDisplayOptions({ plasmidOnly: true, showMechanisms: 'yes', extra: 1 }),
    ).toEqual({
      plasmidOnly: true,
    })
  })

  it('ignores the removed pinPathogens toggle', () => {
    expect(parseDisplayOptions({ pinPathogens: false, plasmidOnly: true })).toEqual({
      plasmidOnly: true,
    })
  })

  it.each([[null], ['x'], [[]], [undefined]])('returns {} for %j', (value) => {
    expect(parseDisplayOptions(value)).toEqual({})
  })
})

describe('parseProtectedNodeIds', () => {
  it('accepts string arrays, including an empty one', () => {
    expect(parseProtectedNodeIds(['p1', 'g1'])).toEqual(['p1', 'g1'])
    expect(parseProtectedNodeIds([])).toEqual([])
  })

  it.each([['p1', 1], ['p1', null], [{}], ['p1'], [null], [undefined]])(
    'drops %j',
    (value) => {
      expect(parseProtectedNodeIds(value)).toBeUndefined()
    },
  )
})

describe('parseToolResult', () => {
  it('carries valid layout, displayOptions, and protectedNodeIds hints', () => {
    const parsed = parseToolResult({
      structuredContent: {
        graph,
        layout: 'hierarchical',
        displayOptions: { plasmidOnly: true, pinPathogens: false },
        protectedNodeIds: ['p1', 'g1'],
      },
    })
    expect(parsed?.layout).toBe('hierarchical')
    expect(parsed?.displayOptions).toEqual({ plasmidOnly: true })
    expect(parsed?.protectedNodeIds).toEqual(['p1', 'g1'])
  })

  it('omits malformed layout, displayOptions, and protectedNodeIds hints without rejecting the result', () => {
    const parsed = parseToolResult({
      structuredContent: {
        graph,
        layout: 'spiral',
        displayOptions: 'nope',
        protectedNodeIds: 'p1',
      },
    })
    expect(parsed).not.toBeNull()
    expect(parsed).not.toHaveProperty('layout')
    expect(parsed).not.toHaveProperty('displayOptions')
    expect(parsed).not.toHaveProperty('protectedNodeIds')
  })

  it('keeps only string entries and turns an empty hint into an empty list', () => {
    expect(
      parseToolResult({ structuredContent: { graph, protectedNodeIds: ['p1', 42, null] } })
        ?.protectedNodeIds,
    ).toEqual(['p1'])
    expect(
      parseToolResult({ structuredContent: { graph, protectedNodeIds: [] } })?.protectedNodeIds,
    ).toEqual([])
  })

  it('carries a valid protectedNodeIds hint', () => {
    const parsed = parseToolResult({
      structuredContent: { graph, protectedNodeIds: ['p1', 'g1'] },
    })
    expect(parsed?.protectedNodeIds).toEqual(['p1', 'g1'])
  })

  it('omits missing and malformed protectedNodeIds hints without rejecting the result', () => {
    const malformed: unknown[] = [
      { graph },
      { graph, protectedNodeIds: 'p1' },
      { graph, protectedNodeIds: ['p1', 7] },
      { graph, protectedNodeIds: { id: 'p1' } },
    ]
    for (const structuredContent of malformed) {
      const parsed = parseToolResult({ structuredContent })
      expect(parsed).not.toBeNull()
      expect(parsed).not.toHaveProperty('protectedNodeIds')
    }
  })

  it('returns defaults for missing optional fields', () => {
    expect(parseToolResult({ structuredContent: { graph } })).toEqual({
      graph,
      filters: {},
      nodeDetails: {},
      prevalence: {},
      truncated: false,
      elapsedMs: 0,
    })
  })

  it('accepts snake_case elapsed_ms and truncation flag', () => {
    const parsed = parseToolResult({
      structuredContent: { graph, truncated: true, elapsed_ms: 12, nodeDetails: { p1: {} } },
    })
    expect(parsed?.elapsedMs).toBe(12)
    expect(parsed?.truncated).toBe(true)
    expect(parsed?.nodeDetails).toEqual({ p1: {} })
  })

  it('rejects results without structured content or with a malformed graph', () => {
    expect(parseToolResult(null)).toBeNull()
    expect(parseToolResult({ content: [] })).toBeNull()
    expect(parseToolResult({ structuredContent: { graph: { nodes: [] } } })).toBeNull()
  })
})

describe('inspector snapshot guards', () => {
  it('validates node details', () => {
    const details = {
      node,
      neighborCounts: { HARBORS: 1 },
      harbors: { total: 1, matching: 1, plasmidBorne: 0 },
    }
    expect(isNodeDetails(details)).toBe(true)
    expect(isNodeDetails({ ...details, harbors: { total: 1 } })).toBe(false)
    expect(isNodeDetails({ ...details, node: { id: 'x' } })).toBe(false)
  })

  it('validates prevalence breakdown containers', () => {
    expect(isPrevalenceBreakdown({ rows: [], totalMatching: 0 })).toBe(true)
    expect(isPrevalenceBreakdown({ rows: {}, totalMatching: 0 })).toBe(false)
    expect(isPrevalenceBreakdown({ rows: [] })).toBe(false)
  })
})

describe('toolErrorMessage', () => {
  it('joins text content items', () => {
    expect(
      toolErrorMessage({
        content: [{ type: 'text', text: 'a' }, { type: 'image' }, { text: 'b' }],
      }),
    ).toBe('a\nb')
  })

  it('falls back to a generic message', () => {
    expect(toolErrorMessage({ content: [] })).toBe(
      'The expand_node tool did not return a valid graph.',
    )
    expect(toolErrorMessage(undefined)).toBe('The expand_node tool did not return a valid graph.')
  })
})
