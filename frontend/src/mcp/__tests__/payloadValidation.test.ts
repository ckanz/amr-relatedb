import { describe, expect, it } from 'vitest'
import {
  isNodeDetails,
  isPrevalenceBreakdown,
  parseFilters,
  parseGraph,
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

describe('parseToolResult', () => {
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
      toolErrorMessage({ content: [{ type: 'text', text: 'a' }, { type: 'image' }, { text: 'b' }] }),
    ).toBe('a\nb')
  })

  it('falls back to a generic message', () => {
    expect(toolErrorMessage({ content: [] })).toBe(
      'The expand_node tool did not return a valid graph.',
    )
    expect(toolErrorMessage(undefined)).toBe('The expand_node tool did not return a valid graph.')
  })
})
