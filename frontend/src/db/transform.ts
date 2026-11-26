import type {
  GraphData,
  GraphNode,
  GraphRel,
  NodeLabel,
  RelateWireNode,
  RelateWireRelationship,
} from '../types/amr'
import { LABEL_COLORS } from '../types/amr'
import { isRecord } from '../utils/typeGuards'

function isNodeLabel(value: string): value is NodeLabel {
  return Object.hasOwn(LABEL_COLORS, value)
}

function isWireNode(value: unknown): value is RelateWireNode {
  return (
    isRecord(value) &&
    value.kind === 'node' &&
    typeof value.id === 'number' &&
    Array.isArray(value.labels) &&
    value.labels.every((label) => typeof label === 'string') &&
    isRecord(value.properties)
  )
}

function isWireRelationship(value: unknown): value is RelateWireRelationship {
  return (
    isRecord(value) &&
    value.kind === 'relationship' &&
    typeof value.id === 'number' &&
    (value.type === undefined || typeof value.type === 'string') &&
    typeof value.start_node === 'number' &&
    typeof value.end_node === 'number' &&
    isRecord(value.properties)
  )
}

/**
 * Relate rows contain arbitrarily nested arrays and column objects. Walk the whole
 * envelope because entity columns differ by query; the shared visited set also makes
 * repeated references and cyclic JavaScript values safe to normalize.
 */
function collectWireEntities(
  value: unknown,
  nodes: RelateWireNode[],
  relationships: RelateWireRelationship[],
  visited: Set<object>,
): void {
  if (Array.isArray(value)) {
    if (visited.has(value)) return
    visited.add(value)
    for (const item of value) {
      collectWireEntities(item, nodes, relationships, visited)
    }
    return
  }

  if (!isRecord(value) || visited.has(value)) return
  visited.add(value)

  if (isWireNode(value)) {
    nodes.push(value)
    return
  }
  if (isWireRelationship(value)) {
    relationships.push(value)
    return
  }

  for (const nested of Object.values(value)) {
    collectWireEntities(nested, nodes, relationships, visited)
  }
}

/**
 * Normalizes heterogeneous Cypher rows into domain nodes and relationships.
 * Nodes require a string domain ID and a recognized label; relationships are kept
 * only when both endpoints survived that validation. Duplicate entities retain the
 * first occurrence so result order determines which property snapshot wins.
 */
export function toGraphData<Row extends object>(rows: readonly Row[]): GraphData {
  const wireNodes: RelateWireNode[] = []
  const wireRelationships: RelateWireRelationship[] = []
  const visited = new Set<object>()

  for (const row of rows) {
    collectWireEntities(row, wireNodes, wireRelationships, visited)
  }

  const nodes = new Map<string, GraphNode>()
  const domainIdByInternalId = new Map<number, string>()

  for (const wireNode of wireNodes) {
    const id = wireNode.properties.id
    const label = wireNode.labels.find(isNodeLabel)
    if (typeof id !== 'string' || label === undefined) continue

    domainIdByInternalId.set(wireNode.id, id)
    if (!nodes.has(id)) {
      nodes.set(id, { id, label, properties: wireNode.properties })
    }
  }

  const rels = new Map<string, GraphRel>()
  for (const wireRelationship of wireRelationships) {
    const from = domainIdByInternalId.get(wireRelationship.start_node)
    const to = domainIdByInternalId.get(wireRelationship.end_node)
    const type = wireRelationship.type
    if (from === undefined || to === undefined || type === undefined) continue

    // NVL and graph state require stable domain identity. This key intentionally
    // collapses parallel relationships of the same type between the same endpoints.
    const id = `${from}|${type}|${to}`
    if (!rels.has(id)) {
      rels.set(id, {
        id,
        from,
        to,
        type,
        properties: wireRelationship.properties,
      })
    }
  }

  return { nodes: [...nodes.values()], rels: [...rels.values()] }
}

function mergeById<T extends { id: string }>(existing: readonly T[], incoming: readonly T[]): T[] {
  const merged = new Map(existing.map((item) => [item.id, item]))
  for (const item of incoming) {
    if (!merged.has(item.id)) merged.set(item.id, item)
  }
  return [...merged.values()]
}

/** Combines graphs by stable entity ID, retaining `a`'s version of duplicates. */
export function mergeGraphData(a: GraphData, b: GraphData): GraphData {
  return {
    nodes: mergeById(a.nodes, b.nodes),
    rels: mergeById(a.rels, b.rels),
  }
}
