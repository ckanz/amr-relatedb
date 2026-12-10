import { activePrevalence, isPlasmidBorne } from '../db/filters'
import { toHarborsPrevalence } from './nvlStyling'
import type { GraphNode, GraphRel, NodeLabel, QueryFilters } from '../types/amr'

/** Dwell time a node must stay hovered before its tooltip (and NVL preview) mounts. */
export const NODE_HOVER_DEBOUNCE_MS = 250

const TOOLTIP_WIDTH = 288
/** Fallback estimate for the text-only tooltip until its rendered size has been measured. */
const TOOLTIP_HEIGHT = 128
const POINTER_OFFSET = 16
const VIEWPORT_MARGIN = 8

const NEIGHBOR_TYPE_TEXT: Record<NodeLabel, (count: number) => string> = {
  ResistanceGene: (count) => `${count} resistance ${count === 1 ? 'gene' : 'genes'}`,
  Pathogen: (count) => `${count} ${count === 1 ? 'pathogen' : 'pathogens'}`,
  DrugClass: (count) => `${count} drug ${count === 1 ? 'class' : 'classes'}`,
  Mechanism: (count) => `${count} ${count === 1 ? 'mechanism' : 'mechanisms'}`,
}

/** Viewport position for the tooltip, kept fully on screen however close the pointer is to an edge. */
export interface TooltipPlacement {
  left: number
  top: number
}

/**
 * Clamps a tooltip anchored `POINTER_OFFSET` below-right of the pointer into the viewport,
 * using the tooltip's measured footprint. Degenerate viewports smaller than the tooltip
 * keep it pinned at the margin instead of mirroring past the pointer.
 */
export function computeTooltipPlacement(
  pointerX: number,
  pointerY: number,
  viewportWidth: number,
  viewportHeight: number,
  {
    width = TOOLTIP_WIDTH,
    height = TOOLTIP_HEIGHT,
    offset = POINTER_OFFSET,
    margin = VIEWPORT_MARGIN,
  }: { width?: number; height?: number; offset?: number; margin?: number } = {},
): TooltipPlacement {
  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), Math.max(min, max))

  return {
    left: clamp(pointerX + offset, margin, Math.max(margin, viewportWidth - width - margin)),
    top: clamp(pointerY + offset, margin, Math.max(margin, viewportHeight - height - margin)),
  }
}

/**
 * Returns the hovered node and the different-label nodes reachable within two visible-graph
 * hops. The hovered node is always included; same-label neighbors are still traversed so a
 * different-label node two hops away is not hidden by an intermediate same-label node.
 */
export function getHoverHighlightNodeIds(
  node: GraphNode,
  nodes: ReadonlyMap<string, GraphNode>,
  relationships: ReadonlyMap<string, GraphRel>,
): Set<string> {
  const adjacency = new Map<string, Set<string>>()
  for (const rel of relationships.values()) {
    if (!nodes.has(rel.from) || !nodes.has(rel.to)) {
      continue
    }
    const fromNeighbors = adjacency.get(rel.from) ?? new Set<string>()
    fromNeighbors.add(rel.to)
    adjacency.set(rel.from, fromNeighbors)
    const toNeighbors = adjacency.get(rel.to) ?? new Set<string>()
    toNeighbors.add(rel.from)
    adjacency.set(rel.to, toNeighbors)
  }

  const highlighted = new Set<string>([node.id])
  const visited = new Set<string>([node.id])
  let frontier = new Set<string>([node.id])
  for (let depth = 0; depth < 2 && frontier.size > 0; depth += 1) {
    const nextFrontier = new Set<string>()
    for (const id of frontier) {
      for (const neighborId of adjacency.get(id) ?? []) {
        if (visited.has(neighborId)) {
          continue
        }
        visited.add(neighborId)
        nextFrontier.add(neighborId)
        const neighbor = nodes.get(neighborId)
        if (neighbor !== undefined && neighbor.label !== node.label) {
          highlighted.add(neighborId)
        }
      }
    }
    frontier = nextFrontier
  }

  return highlighted
}

/** The hovered node's visible 1-hop neighborhood plus its connection summary. */
export interface OneHopContext {
  /** The hovered node first, then its direct 1-hop neighbors in `visibleGraph`. */
  nodes: GraphNode[]
  /** Relationships between the hovered node and those neighbors. */
  rels: GraphRel[]
  /** Number of relationships connecting the hovered node to visible neighbors. */
  totalConnections: number
  /** Connecting relationship counts keyed by the neighbor's label. */
  neighborCounts: Map<NodeLabel, number>
  /** HARBORS edges attached to the hovered node. */
  harborsCount: number
  /** HARBORS edges with plasmid-borne measurements under the active filters. */
  plasmidBorneCount: number
  /** Mean active-mode prevalence across HARBORS edges, or null when none measured. */
  avgActivePrevalence: number | null
}

/**
 * Collects the hovered node's 1-hop neighborhood from the visible graph: only relationships
 * whose other endpoint is visible are kept, so layer toggles and filters shape the summary.
 */
export function getOneHopContext(
  node: GraphNode,
  nodes: ReadonlyMap<string, GraphNode>,
  relationships: ReadonlyMap<string, GraphRel>,
  filters: QueryFilters,
): OneHopContext {
  const neighbors = new Map<string, GraphNode>()
  const connectingRels: GraphRel[] = []
  const neighborCounts = new Map<NodeLabel, number>()
  const prevalences: number[] = []
  let harborsCount = 0
  let plasmidBorneCount = 0

  for (const rel of relationships.values()) {
    const isFrom = rel.from === node.id
    const isTo = rel.to === node.id
    if (!isFrom && !isTo) {
      continue
    }

    const neighbor = nodes.get(isFrom ? rel.to : rel.from)
    if (neighbor === undefined) {
      continue
    }

    connectingRels.push(rel)
    neighbors.set(neighbor.id, neighbor)
    neighborCounts.set(neighbor.label, (neighborCounts.get(neighbor.label) ?? 0) + 1)

    if (rel.type === 'HARBORS') {
      harborsCount += 1
      const prevalence = toHarborsPrevalence(rel)
      const activeValue = activePrevalence(prevalence, filters)
      if (activeValue !== null) {
        prevalences.push(activeValue)
      }
      if (isPlasmidBorne(prevalence, filters)) {
        plasmidBorneCount += 1
      }
    }
  }

  return {
    nodes: [node, ...neighbors.values()],
    rels: connectingRels,
    totalConnections: connectingRels.length,
    neighborCounts,
    harborsCount,
    plasmidBorneCount,
    avgActivePrevalence:
      prevalences.length > 0
        ? prevalences.reduce((sum, value) => sum + value, 0) / prevalences.length
        : null,
  }
}

/** Renders neighbor-label counts as a compact "2 pathogens · 1 drug class" sentence. */
export function neighborBreakdownText(counts: ReadonlyMap<NodeLabel, number>): string {
  return [...counts]
    .filter(([, count]) => count > 0)
    .map(([label, count]) => NEIGHBOR_TYPE_TEXT[label](count))
    .join(' · ')
}
