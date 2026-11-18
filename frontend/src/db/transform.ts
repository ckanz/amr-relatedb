import type {
  GraphData,
  GraphNode,
  GraphRel,
  NodeLabel,
  RelateWireNode,
  RelateWireRelationship,
} from '../types/amr'
import { LABEL_COLORS } from '../types/amr'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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

export function mergeGraphData(a: GraphData, b: GraphData): GraphData {
  return {
    nodes: mergeById(a.nodes, b.nodes),
    rels: mergeById(a.rels, b.rels),
  }
}
