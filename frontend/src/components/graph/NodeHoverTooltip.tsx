import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { GraphLabel, Typography } from '@neo4j-ndl/react'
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

const TOOLTIP_WIDTH = 288

/** Measured rendered size of the tooltip, used to clamp it into the viewport. */
interface MeasuredSize {
  width: number
  height: number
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
 * Transient text-only hover tooltip for one graph node: name, color-coded label, an
 * optional CARD description preview, and a concise connection summary of its visible
 * 1-hop neighborhood. It is never interactive and is clamped into the viewport.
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

  const name =
    typeof node.properties.name === 'string' && node.properties.name !== ''
      ? node.properties.name
      : node.id
  const rawDescription = node.properties.description
  const description =
    typeof rawDescription === 'string' && rawDescription.trim() !== ''
      ? rawDescription.trim()
      : null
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

      {description !== null && (
        <p
          className="node-hover-tooltip-description"
          style={{
            display: '-webkit-box',
            WebkitBoxOrient: 'vertical',
            WebkitLineClamp: 2,
            overflow: 'hidden',
            margin: 0,
            color: 'var(--theme-color-neutral-text-weak)',
            fontSize: '0.75rem',
            lineHeight: 1.4,
          }}
        >
          {description}
        </p>
      )}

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
    </div>
  )
}

export default NodeHoverTooltip
