import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Node as NvlNode, NvlOptions } from '@neo4j-nvl/base'
import { GraphLabel, Typography } from '@neo4j-ndl/react'
import { StaticPictureWrapper } from '@neo4j-nvl/react'
import { toNvlNode, toNvlRelationship } from '../../graph/nvlStyling'
import {
  computeTooltipPlacement,
  getOneHopContext,
  neighborBreakdownText,
} from '../../graph/nodeHover'
import {
  LABEL_COLORS,
  type GraphNode,
  type GraphRel,
  type QueryFilters,
} from '../../types/amr'

const PREVIEW_WIDTH = 264
const PREVIEW_HEIGHT = 132
const TOOLTIP_WIDTH = 288
/** The hovered node is drawn larger than its compact neighbors so it reads as the hub. */
const HOVERED_NODE_SIZE = 24

/** Measured rendered size of the tooltip, used to clamp it into the viewport. */
interface MeasuredSize {
  width: number
  height: number
}

// NVL mutates this object during construction (it adds `disableWebGL` after probing WebGL
// support), so it must stay extensible. A frozen object makes StaticPictureWrapper throw.
const PREVIEW_NVL_OPTIONS: NvlOptions = {
  layout: 'forceDirected',
  renderer: 'webgl',
  disableWebWorkers: true,
  disableTelemetry: true,
}

export interface NodeHoverTooltipProps {
  /** The hovered node the tooltip summarizes. */
  node: GraphNode
  /** Nodes of the current visible graph; 1-hop neighbors are read from it. */
  nodes: ReadonlyMap<string, GraphNode>
  relationships: ReadonlyMap<string, GraphRel>
  filters: QueryFilters
  /** Viewport (client) coordinates of the pointer when the hover dwell completed. */
  pointerX: number
  pointerY: number
}

/**
 * Transient hover tooltip for one graph node: name, color-coded label, a concise connection
 * summary of its visible 1-hop neighborhood, and a `StaticPictureWrapper` preview of exactly
 * that neighborhood. It is never interactive and is clamped into the viewport.
 */
export function NodeHoverTooltip({
  node,
  nodes,
  relationships,
  filters,
  pointerX,
  pointerY,
}: NodeHoverTooltipProps) {
  const context = useMemo(
    () => getOneHopContext(node, nodes, relationships, filters),
    [node, nodes, relationships, filters],
  )
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [measuredSize, setMeasuredSize] = useState<MeasuredSize | null>(null)
  useLayoutEffect(() => {
    const element = tooltipRef.current
    if (element === null) {
      return
    }
    const measure = () => {
      const { width, height } = element.getBoundingClientRect()
      // jsdom (and hidden elements) report 0×0: keep the estimate instead of clamping to a corner.
      if (width <= 0 || height <= 0) {
        return
      }
      setMeasuredSize((previous) =>
        previous?.width === width && previous?.height === height ? previous : { width, height },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const placement = useMemo(
    () =>
      computeTooltipPlacement(pointerX, pointerY, window.innerWidth, window.innerHeight, {
        width: measuredSize?.width,
        height: measuredSize?.height,
      }),
    [pointerX, pointerY, measuredSize],
  )
  const previewNodes = useMemo<NvlNode[]>(
    () =>
      context.nodes.map((graphNode) =>
        graphNode.id === node.id
          ? {
              ...toNvlNode(graphNode, { compact: true, selectedNodeId: node.id }),
              size: HOVERED_NODE_SIZE,
            }
          : toNvlNode(graphNode, { compact: true }),
      ),
    [context.nodes, node.id],
  )
  const previewRels = useMemo(
    () => context.rels.map((rel) => toNvlRelationship(rel, filters, { compact: true })),
    [context.rels, filters],
  )

  const name =
    typeof node.properties.name === 'string' && node.properties.name !== ''
      ? node.properties.name
      : node.id
  const showsPrevalence =
    (node.label === 'ResistanceGene' || node.label === 'Pathogen') && context.harborsCount > 0
  const prevalenceMode = filters.includeStrictVariants ? 'strict-variant' : 'perfect-match'

  return (
    <div
      ref={tooltipRef}
      className="node-hover-tooltip"
      role="tooltip"
      style={{ left: placement.left, top: placement.top, width: TOOLTIP_WIDTH }}
    >
      <span className="node-hover-tooltip-header">
        <Typography as="span" variant="subheading-small" className="node-hover-tooltip-name">
          {name}
        </Typography>
        <GraphLabel as="span" type="node" size="small" color={LABEL_COLORS[node.label]}>
          {node.label}
        </GraphLabel>
      </span>

      {context.totalConnections === 0 ? (
        <p className="node-hover-tooltip-summary">No direct connections in the current view</p>
      ) : (
        <p className="node-hover-tooltip-summary">
          <span>
            {context.totalConnections} direct{' '}
            {context.totalConnections === 1 ? 'connection' : 'connections'}
          </span>
          {context.neighborCounts.size > 0 && (
            <span>{neighborBreakdownText(context.neighborCounts)}</span>
          )}
        </p>
      )}

      {showsPrevalence && (
        <p className="node-hover-tooltip-prevalence">
          {context.avgActivePrevalence === null
            ? `${context.plasmidBorneCount} plasmid-borne`
            : `Prevalence (${prevalenceMode}): ${context.avgActivePrevalence.toFixed(1)}% avg · ${context.plasmidBorneCount} plasmid-borne`}
        </p>
      )}

      <div className="node-hover-tooltip-preview" aria-label="One-hop neighborhood preview">
        <StaticPictureWrapper
          nodes={previewNodes}
          rels={previewRels}
          width={PREVIEW_WIDTH}
          height={PREVIEW_HEIGHT}
          format="png"
          nvlOptions={PREVIEW_NVL_OPTIONS}
        />
      </div>
    </div>
  )
}

export default NodeHoverTooltip
