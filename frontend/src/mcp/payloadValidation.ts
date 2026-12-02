import type {
  GraphData,
  GraphNode,
  GraphRel,
  NodeLabel,
  QueryFilters,
} from '../types/amr'
import type { NodeDetails, PrevalenceBreakdown } from '../types/inspector'
import { isRecord } from '../utils/typeGuards'

const NODE_LABELS = new Set<NodeLabel>([
  'Pathogen',
  'ResistanceGene',
  'DrugClass',
  'Mechanism',
])

/** Validated `structuredContent` of an MCP graph tool result. */
export interface WidgetStructuredContent {
  graph: GraphData
  filters: Partial<QueryFilters>
  nodeDetails: Record<string, unknown>
  prevalence: Record<string, unknown>
  truncated: boolean
  elapsedMs: number
}

function isGraphNode(value: unknown): value is GraphNode {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    NODE_LABELS.has(value.label as NodeLabel) &&
    isRecord(value.properties)
  )
}

function isGraphRel(value: unknown): value is GraphRel {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.from === 'string' &&
    typeof value.to === 'string' &&
    typeof value.type === 'string' &&
    isRecord(value.properties)
  )
}

/** Accepts only complete graph arrays with recognized labels and record-valued properties. */
export function parseGraph(value: unknown): GraphData | null {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.rels)) {
    return null
  }
  if (!value.nodes.every(isGraphNode) || !value.rels.every(isGraphRel)) {
    return null
  }

  return { nodes: value.nodes, rels: value.rels }
}

/** Copies only recognized, correctly typed filters; omitted values use app defaults. */
export function parseFilters(value: unknown): Partial<QueryFilters> {
  if (!isRecord(value)) {
    return {}
  }

  const filters: Partial<QueryFilters> = {}
  if (typeof value.priorityOnly === 'boolean') {
    filters.priorityOnly = value.priorityOnly
  }
  if (typeof value.minPrevalence === 'number' && Number.isFinite(value.minPrevalence)) {
    filters.minPrevalence = value.minPrevalence
  }
  if (typeof value.includeStrictVariants === 'boolean') {
    filters.includeStrictVariants = value.includeStrictVariants
  }
  return filters
}

/**
 * Validates untrusted host data at the iframe boundary. A malformed graph invalidates
 * the whole result; optional filters and inspector snapshots are isolated so bad fields
 * cannot coerce graph values or introduce wrongly typed settings. Missing optional data
 * falls back to defaults, and inspector loaders validate their per-node snapshots again.
 */
export function parseToolResult(result: unknown): WidgetStructuredContent | null {
  if (!isRecord(result) || !isRecord(result.structuredContent)) {
    return null
  }

  const structuredContent = result.structuredContent
  const graph = parseGraph(structuredContent.graph)
  if (graph === null) {
    return null
  }

  const elapsedMs = structuredContent.elapsedMs ?? structuredContent.elapsed_ms
  return {
    graph,
    filters: parseFilters(structuredContent.filters),
    nodeDetails: isRecord(structuredContent.nodeDetails) ? structuredContent.nodeDetails : {},
    prevalence: isRecord(structuredContent.prevalence) ? structuredContent.prevalence : {},
    truncated: structuredContent.truncated === true,
    elapsedMs: typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) ? elapsedMs : 0,
  }
}

/** Validates the node and summary counts before a host snapshot reaches the inspector. */
export function isNodeDetails(value: unknown): value is NodeDetails {
  return (
    isRecord(value) &&
    isGraphNode(value.node) &&
    isRecord(value.neighborCounts) &&
    isRecord(value.harbors) &&
    typeof value.harbors.total === 'number' &&
    typeof value.harbors.matching === 'number' &&
    typeof value.harbors.plasmidBorne === 'number'
  )
}

/**
 * Checks the breakdown container contract. Rows are rendered through null-safe
 * formatting helpers, so per-measurement formatting is left to them.
 */
export function isPrevalenceBreakdown(value: unknown): value is PrevalenceBreakdown {
  return (
    isRecord(value) && Array.isArray(value.rows) && typeof value.totalMatching === 'number'
  )
}

/** Joins text content items from a failed tool result, with a generic fallback message. */
export function toolErrorMessage(result: unknown): string {
  if (isRecord(result) && Array.isArray(result.content)) {
    const text = result.content
      .map((item) => (isRecord(item) && typeof item.text === 'string' ? item.text : ''))
      .filter(Boolean)
      .join('\n')
    if (text !== '') {
      return text
    }
  }
  return 'The expand_node tool did not return a valid graph.'
}
