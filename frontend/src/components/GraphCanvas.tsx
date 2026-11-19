import { useCallback, useMemo, useRef, useState } from 'react'
import NVL, {
  type ExternalCallbacks,
  type Node,
  type NvlOptions,
  type Relationship,
} from '@neo4j-nvl/base'
import { InteractiveNvlWrapper, type MouseEventCallbacks } from '@neo4j-nvl/react'
import { Banner, Box, Divider, GraphLabel, IconButton, Typography } from '@neo4j-ndl/react'
import {
  ArrowsPointingOutOutlineIcon,
  MagnifyingGlassMinusOutlineIcon,
  MagnifyingGlassPlusOutlineIcon,
  ShareOutlineIcon,
  TrashOutlineIcon,
} from '@neo4j-ndl/react/icons'
import { isPlasmidBorne } from '../db/filters'
import type { HarborsPrevalence } from '../db/filters'
import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import {
  LABEL_COLORS,
  type GraphNode,
  type GraphRel,
  type NodeLabel,
  type QueryFilters,
} from '../types/amr'

const NON_PRIORITY_PATHOGEN_COLOR = '#EF9A9A'
const DEFAULT_RELATIONSHIP_COLOR = '#90A4AE'
const HARBORS_COLOR = '#607D8B'
const PLASMID_HARBORS_COLOR = '#8E24AA'
const CANVAS_NODE_LIMIT = 1000
const NODE_LABELS: Array<{ label: NodeLabel; name: string }> = [
  { label: 'Pathogen', name: 'Pathogen' },
  { label: 'ResistanceGene', name: 'Resistance gene' },
  { label: 'DrugClass', name: 'Drug class' },
  { label: 'Mechanism', name: 'Mechanism' },
]

interface GraphCanvasProps {
  filters: QueryFilters
  isReady: boolean
  graphState: GraphStateApi
  expansion: NodeExpansionApi
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function toHarborsPrevalence(rel: GraphRel): HarborsPrevalence {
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

function toNvlNode(node: GraphNode, selectedNodeId: string | null): Node {
  const name = node.properties.name
  const isNonPriorityPathogen = node.label === 'Pathogen' && node.properties.isPriority === false

  return {
    id: node.id,
    color: isNonPriorityPathogen ? NON_PRIORITY_PATHOGEN_COLOR : LABEL_COLORS[node.label],
    caption: typeof name === 'string' ? name : node.id,
    size: isNonPriorityPathogen ? 18 : 26,
    selected: node.id === selectedNodeId,
  }
}

function toNvlRelationship(rel: GraphRel, filters: QueryFilters): Relationship {
  const plasmidBorne = rel.type === 'HARBORS' && isPlasmidBorne(toHarborsPrevalence(rel), filters)

  return {
    id: rel.id,
    from: rel.from,
    to: rel.to,
    type: rel.type,
    caption: plasmidBorne ? `${rel.type} (plasmid)` : rel.type,
    color: plasmidBorne
      ? PLASMID_HARBORS_COLOR
      : rel.type === 'HARBORS'
        ? HARBORS_COLOR
        : DEFAULT_RELATIONSHIP_COLOR,
    width: plasmidBorne ? 3 : rel.type === 'HARBORS' ? 2 : 1,
  }
}

function GraphLegend({ filters }: { filters: QueryFilters }) {
  return (
    <aside className="graph-legend" aria-label="Graph legend">
      <Typography as="h3" variant="subheading-small">
        Graph key
      </Typography>
      <div className="legend-node-types">
        {NODE_LABELS.map(({ label, name }) => (
          <GraphLabel key={label} as="span" type="node" size="small" color={LABEL_COLORS[label]}>
            {name}
          </GraphLabel>
        ))}
      </div>
      <div className="legend-relationships">
        {!filters.priorityOnly && (
          <span className="legend-relationship-item">
            <span
              className="legend-node-swatch legend-node-swatch-small"
              style={{ backgroundColor: NON_PRIORITY_PATHOGEN_COLOR }}
            />
            Non-priority pathogen
          </span>
        )}
        <span className="legend-relationship-item">
          <span className="legend-relationship-swatch" style={{ backgroundColor: HARBORS_COLOR }} />
          HARBORS
        </span>
        <span className="legend-relationship-item">
          <span
            className="legend-relationship-swatch legend-relationship-swatch-plasmid"
            style={{ backgroundColor: PLASMID_HARBORS_COLOR }}
          />
          Plasmid-borne
        </span>
      </div>
    </aside>
  )
}

export function GraphCanvas({ filters, isReady, graphState, expansion }: GraphCanvasProps) {
  const { nodes, relationships, selectedNodeId, clear, setSelectedNodeId } = graphState
  const { expand, invalidate } = expansion
  const [initializationError, setInitializationError] = useState<Error | null>(null)
  const nvlRef = useRef<NVL>(null)

  const mouseEventCallbacks = useMemo<MouseEventCallbacks>(
    () => ({
      onNodeClick: (node) => setSelectedNodeId(node.id),
      onCanvasClick: () => setSelectedNodeId(null),
      onNodeDoubleClick: (node: Node) => expand(node.id),
      onZoomAndPan: true,
      onPan: true,
      onDrag: true,
      onHover: true,
    }),
    [expand, setSelectedNodeId],
  )

  const handleFit = useCallback(() => {
    nvlRef.current?.fit(Array.from(nodes.keys()))
  }, [nodes])

  const handleZoom = useCallback((factor: number) => {
    const currentScale = nvlRef.current?.getScale()
    if (currentScale !== undefined) {
      nvlRef.current?.setZoom(currentScale * factor)
    }
  }, [])

  const handleClear = useCallback(() => {
    invalidate()
    clear()
    setInitializationError(null)
  }, [clear, invalidate])

  const nvlNodes = useMemo<Node[]>(
    () => Array.from(nodes.values(), (node) => toNvlNode(node, selectedNodeId)),
    [nodes, selectedNodeId],
  )
  const nvlRelationships = useMemo<Relationship[]>(
    () => Array.from(relationships.values(), (rel) => toNvlRelationship(rel, filters)),
    [filters, relationships],
  )
  const useWebGL = nodes.size > CANVAS_NODE_LIMIT
  const nvlOptions = useMemo<NvlOptions>(
    () => ({
      layout: 'forceDirected',
      renderer: useWebGL ? 'webgl' : 'canvas',
      disableTelemetry: true,
    }),
    [useWebGL],
  )
  const nvlCallbacks = useMemo<ExternalCallbacks>(
    () => ({
      onLayoutDone: () => {
        const nvl = nvlRef.current
        if (nvl === null) {
          return
        }

        const nodeIds = nvl.getNodes().map((node) => node.id)
        if (nodeIds.length > 0) {
          nvl.fit(nodeIds)
        }
      },
      onError: (renderError) => {
        setInitializationError(
          renderError instanceof Error ? renderError : new Error(String(renderError)),
        )
      },
      onWebGLContextLost: () => {
        nvlRef.current?.restart({ renderer: 'canvas' }, true)
      },
    }),
    [],
  )

  return (
    <section className="graph-canvas" aria-label="AMR graph canvas">
      <div className="graph-nvl-container">
        <InteractiveNvlWrapper
          ref={nvlRef}
          nodes={nvlNodes}
          rels={nvlRelationships}
          nvlOptions={nvlOptions}
          nvlCallbacks={nvlCallbacks}
          mouseEventCallbacks={mouseEventCallbacks}
          onInitializationError={(error: unknown) => {
            setInitializationError(error instanceof Error ? error : new Error(String(error)))
          }}
          className="graph-nvl"
        />
      </div>
      {isReady && nodes.size === 0 && (
        <Box className="graph-empty-state" padding="32" borderRadius="xl">
          <Box className="empty-state-icon" padding="16" borderRadius="full">
            <ShareOutlineIcon aria-hidden="true" />
          </Box>
          <Typography as="h3" variant="title-3">
            A world of resistance to explore
          </Typography>
          <Typography variant="body-medium" className="empty-state-description">
            Choose a curated view or search the graph to start tracing relationships between
            pathogens, genes, and drug classes.
          </Typography>
        </Box>
      )}
      <div className="graph-controls" role="group" aria-label="Graph controls">
        <IconButton
          description="Fit graph to view"
          isDisabled={!isReady || nodes.size === 0}
          onClick={handleFit}
        >
          <ArrowsPointingOutOutlineIcon />
        </IconButton>
        <Divider orientation="vertical" />
        <IconButton
          description="Zoom in"
          isDisabled={!isReady || nodes.size === 0}
          onClick={() => handleZoom(1.2)}
        >
          <MagnifyingGlassPlusOutlineIcon />
        </IconButton>
        <IconButton
          description="Zoom out"
          isDisabled={!isReady || nodes.size === 0}
          onClick={() => handleZoom(1 / 1.2)}
        >
          <MagnifyingGlassMinusOutlineIcon />
        </IconButton>
        <Divider orientation="vertical" />
        <IconButton
          description="Clear canvas"
          isDisabled={!isReady || nodes.size === 0}
          onClick={handleClear}
        >
          <TrashOutlineIcon />
        </IconButton>
      </div>
      <GraphLegend filters={filters} />
      {(useWebGL ||
        initializationError !== null ||
        expansion.error !== null ||
        expansion.truncationNotice !== null) && (
        <div className="graph-notices">
          {useWebGL && (
            <Banner variant="info" hasIcon>
              Large-graph mode hides labels to keep navigation smooth. Select a node to inspect it.
            </Banner>
          )}
          {initializationError !== null && (
            <Banner
              variant="danger"
              isAlert
              isCloseable
              hasIcon
              onClose={() => setInitializationError(null)}
            >
              Graph rendering failed: {initializationError.message}
            </Banner>
          )}
          {expansion.error !== null && (
            <Banner variant="danger" isAlert isCloseable hasIcon onClose={expansion.dismissError}>
              Expanding neighbors failed: {expansion.error}
            </Banner>
          )}
          {expansion.truncationNotice !== null && (
            <Banner variant="info" isCloseable hasIcon onClose={expansion.dismissTruncationNotice}>
              {expansion.truncationNotice}
            </Banner>
          )}
        </div>
      )}
    </section>
  )
}

export default GraphCanvas
