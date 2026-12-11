import type { Node, Relationship } from '@neo4j-nvl/base'
import type { HarborsPrevalence } from '../db/filters'
import { isPlasmidBorne } from '../db/filters'
import {
  LABEL_COLORS,
  type GraphNode,
  type NodeLabel,
  type GraphRel,
  type QueryFilters,
} from '../types/amr'
import { NODE_ICONS } from './nodeIcons'

/** Muted pathogen color distinguishing non-priority organisms. */
export const NON_PRIORITY_PATHOGEN_COLOR = '#EF9A9A'
/** Color for relationships without specialized HARBORS styling. */
export const DEFAULT_RELATIONSHIP_COLOR = '#90A4AE'
/** Color for HARBORS relationships without plasmid prevalence in the active mode. */
export const HARBORS_COLOR = '#607D8B'
/** Highlight color for HARBORS relationships with plasmid prevalence. */
export const PLASMID_HARBORS_COLOR = '#8E24AA'
/** Alpha applied to nodes and relationships outside the active hover neighborhood. */
export const HOVER_DIM_OPACITY = 0.5

/**
 * Converts an NVL hex color to an equivalent translucent color for hover de-emphasis.
 * NVL's WebGL shader applies this alpha to both the node face and its icon.
 */
export function dimNvlColor(color: string): string {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color)
  if (match === null) {
    return color
  }

  const [, red, green, blue] = match
  return `rgba(${parseInt(red, 16)}, ${parseInt(green, 16)}, ${parseInt(blue, 16)}, ${HOVER_DIM_OPACITY})`
}

const PATHOGEN_NODE_SIZE = 38
const NON_PRIORITY_PATHOGEN_NODE_SIZE = 28
const DRUG_CLASS_NODE_SIZE = 30
const MECHANISM_NODE_SIZE = 24
const RESISTANCE_GENE_NODE_SIZE = 16
const COMPACT_NODE_SIZE = 15
const COMPACT_NON_PRIORITY_NODE_SIZE = 10

const ROLE_NODE_SIZES: Record<NodeLabel, number> = {
  Pathogen: PATHOGEN_NODE_SIZE,
  DrugClass: DRUG_CLASS_NODE_SIZE,
  Mechanism: MECHANISM_NODE_SIZE,
  ResistanceGene: RESISTANCE_GENE_NODE_SIZE,
}

const PLASMID_HARBORS_WIDTH = 3
const HARBORS_WIDTH = 2
const DEFAULT_RELATIONSHIP_WIDTH = 1
const COMPACT_RELATIONSHIP_WIDTH = 1

/** Presentation controls for converting a domain node to an NVL node. */
export interface NvlNodeOptions {
  selectedNodeId?: string | null
  compact?: boolean
  /** Fixed layout coordinates; when provided the NVL node is emitted as pinned at this position. */
  pinPosition?: { x: number; y: number }
  /** Reduce the node's alpha when it is outside the active hover neighborhood. */
  dimmed?: boolean
}

/** Presentation controls for converting a domain relationship to NVL. */
export interface NvlRelationshipOptions {
  compact?: boolean
  /** Reduce the relationship's alpha when it is outside the active hover neighborhood. */
  dimmed?: boolean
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

/**
 * Maps domain identity and priority metadata to NVL captions, colors, sizes, icons, and
 * selection. Non-compact sizes are role-based (pathogens and drug classes dominate, genes stay
 * small); compact sizes are fixed for Atlas thumbnails. A `pinPosition` pins the node at that
 * position.
 */
export function toNvlNode(
  node: GraphNode,
  { selectedNodeId = null, compact = false, pinPosition, dimmed = false }: NvlNodeOptions = {},
): Node {
  const name = node.properties.name
  const isNonPriorityPathogen = node.label === 'Pathogen' && node.properties.isPriority === false
  const color = isNonPriorityPathogen ? NON_PRIORITY_PATHOGEN_COLOR : LABEL_COLORS[node.label]

  return {
    id: node.id,
    color: dimmed ? dimNvlColor(color) : color,
    icon: NODE_ICONS[node.label],
    ...(compact ? {} : { caption: typeof name === 'string' ? name : node.id }),
    size: compact
      ? isNonPriorityPathogen
        ? COMPACT_NON_PRIORITY_NODE_SIZE
        : COMPACT_NODE_SIZE
      : isNonPriorityPathogen
        ? NON_PRIORITY_PATHOGEN_NODE_SIZE
        : ROLE_NODE_SIZES[node.label],
    selected: node.id === selectedNodeId,
    ...(pinPosition ? { x: pinPosition.x, y: pinPosition.y, pinned: true } : {}),
  }
}

/**
 * Maps a domain relationship to NVL, highlighting HARBORS edges with positive plasmid
 * prevalence under the active filters. Compact mode omits captions and normalizes width.
 */
export function toNvlRelationship(
  rel: GraphRel,
  filters: QueryFilters,
  { compact = false, dimmed = false }: NvlRelationshipOptions = {},
): Relationship {
  const plasmidBorne = rel.type === 'HARBORS' && isPlasmidBorne(toHarborsPrevalence(rel), filters)
  const color = plasmidBorne
    ? PLASMID_HARBORS_COLOR
    : rel.type === 'HARBORS'
      ? HARBORS_COLOR
      : DEFAULT_RELATIONSHIP_COLOR

  return {
    id: rel.id,
    from: rel.from,
    to: rel.to,
    type: rel.type,
    ...(compact ? {} : { caption: plasmidBorne ? `${rel.type} (plasmid)` : rel.type }),
    color: dimmed ? dimNvlColor(color) : color,
    width: compact
      ? COMPACT_RELATIONSHIP_WIDTH
      : plasmidBorne
        ? PLASMID_HARBORS_WIDTH
        : rel.type === 'HARBORS'
          ? HARBORS_WIDTH
          : DEFAULT_RELATIONSHIP_WIDTH,
  }
}
