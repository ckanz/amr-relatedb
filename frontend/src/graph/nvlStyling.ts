import type { Node, Relationship } from '@neo4j-nvl/base'
import type { HarborsPrevalence } from '../db/filters'
import { isPlasmidBorne } from '../db/filters'
import { LABEL_COLORS, type GraphNode, type GraphRel, type QueryFilters } from '../types/amr'

/** Muted pathogen color distinguishing non-priority organisms. */
export const NON_PRIORITY_PATHOGEN_COLOR = '#EF9A9A'
/** Color for relationships without specialized HARBORS styling. */
export const DEFAULT_RELATIONSHIP_COLOR = '#90A4AE'
/** Color for HARBORS relationships without plasmid prevalence in the active mode. */
export const HARBORS_COLOR = '#607D8B'
/** Highlight color for HARBORS relationships with plasmid prevalence. */
export const PLASMID_HARBORS_COLOR = '#8E24AA'

const CANVAS_NODE_SIZE = 26
const COMPACT_NODE_SIZE = 15
const NON_PRIORITY_NODE_SIZE = 18
const COMPACT_NON_PRIORITY_NODE_SIZE = 10

const PLASMID_HARBORS_WIDTH = 3
const HARBORS_WIDTH = 2
const DEFAULT_RELATIONSHIP_WIDTH = 1
const COMPACT_RELATIONSHIP_WIDTH = 1

/** Presentation controls for converting a domain node to an NVL node. */
export interface NvlNodeOptions {
  selectedNodeId?: string | null
  compact?: boolean
}

/** Presentation controls for converting a domain relationship to NVL. */
export interface NvlRelationshipOptions {
  compact?: boolean
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** Extracts typed HARBORS measurements, treating malformed property values as missing. */
export function toHarborsPrevalence(rel: GraphRel): HarborsPrevalence {
  const { properties } = rel

  return {
    perfectPct: nullableNumber(properties.perfectPct),
    perfectSource: nullableString(properties.perfectSource),
    perfectChromosomePct: nullableNumber(properties.perfectChromosomePct),
    perfectPlasmidPct: nullableNumber(properties.perfectPlasmidPct),
    perfectWgsPct: nullableNumber(properties.perfectWgsPct),
    perfectGenomicIslandPct: nullableNumber(properties.perfectGenomicIslandPct),
    strictVariantPct: nullableNumber(properties.strictVariantPct),
    strictVariantSource: nullableString(properties.strictVariantSource),
    strictVariantChromosomePct: nullableNumber(properties.strictVariantChromosomePct),
    strictVariantPlasmidPct: nullableNumber(properties.strictVariantPlasmidPct),
    strictVariantWgsPct: nullableNumber(properties.strictVariantWgsPct),
    strictVariantGenomicIslandPct: nullableNumber(properties.strictVariantGenomicIslandPct),
  }
}

/** Maps domain identity and priority metadata to NVL captions, colors, sizes, and selection. */
export function toNvlNode(
  node: GraphNode,
  { selectedNodeId = null, compact = false }: NvlNodeOptions = {},
): Node {
  const name = node.properties.name
  const isNonPriorityPathogen = node.label === 'Pathogen' && node.properties.isPriority === false

  return {
    id: node.id,
    color: isNonPriorityPathogen ? NON_PRIORITY_PATHOGEN_COLOR : LABEL_COLORS[node.label],
    ...(compact ? {} : { caption: typeof name === 'string' ? name : node.id }),
    size: isNonPriorityPathogen
      ? compact
        ? COMPACT_NON_PRIORITY_NODE_SIZE
        : NON_PRIORITY_NODE_SIZE
      : compact
        ? COMPACT_NODE_SIZE
        : CANVAS_NODE_SIZE,
    selected: node.id === selectedNodeId,
  }
}

/**
 * Maps a domain relationship to NVL, highlighting HARBORS edges with positive plasmid
 * prevalence under the active filters. Compact mode omits captions and normalizes width.
 */
export function toNvlRelationship(
  rel: GraphRel,
  filters: QueryFilters,
  { compact = false }: NvlRelationshipOptions = {},
): Relationship {
  const plasmidBorne = rel.type === 'HARBORS' && isPlasmidBorne(toHarborsPrevalence(rel), filters)

  return {
    id: rel.id,
    from: rel.from,
    to: rel.to,
    type: rel.type,
    ...(compact ? {} : { caption: plasmidBorne ? `${rel.type} (plasmid)` : rel.type }),
    color: plasmidBorne
      ? PLASMID_HARBORS_COLOR
      : rel.type === 'HARBORS'
        ? HARBORS_COLOR
        : DEFAULT_RELATIONSHIP_COLOR,
    width: compact
      ? COMPACT_RELATIONSHIP_WIDTH
      : plasmidBorne
        ? PLASMID_HARBORS_WIDTH
        : rel.type === 'HARBORS'
          ? HARBORS_WIDTH
          : DEFAULT_RELATIONSHIP_WIDTH,
  }
}
