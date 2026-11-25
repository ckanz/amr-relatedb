import { useCallback, useMemo, useRef, useState } from 'react'
import NVL, {
  type ExternalCallbacks,
  type LayoutOptions,
  type Node,
  type NvlOptions,
  type Relationship,
} from '@neo4j-nvl/base'
import { InteractiveNvlWrapper, type MouseEventCallbacks } from '@neo4j-nvl/react'
import {
  Banner,
  Box,
  Divider,
  GraphLabel,
  IconButton,
  SegmentedControl,
  TextButton,
  Typography,
} from '@neo4j-ndl/react'
import {
  ArrowsPointingOutOutlineIcon,
  CircleIcon,
  ConnectedNodesOutlineIcon,
  HierarchyOutlineIcon,
  MagnifyingGlassMinusOutlineIcon,
  MagnifyingGlassPlusOutlineIcon,
  ShareOutlineIcon,
  TrashOutlineIcon,
} from '@neo4j-ndl/react/icons'
import {
  HARBORS_COLOR,
  NON_PRIORITY_PATHOGEN_COLOR,
  PLASMID_HARBORS_COLOR,
  toNvlNode,
  toNvlRelationship,
} from '../graph/nvlStyling'
import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import {
  LABEL_COLORS,
  type GraphDisplayOptions,
  type LayoutMode,
  type NodeLabel,
  type QueryFilters,
} from '../types/amr'

const CANVAS_NODE_LIMIT = 1000
export const HIERARCHICAL_NODE_LIMIT = 250
const EMPTY_LAYOUT_OPTIONS: LayoutOptions = Object.freeze({})
const NODE_LABELS: Array<{ label: NodeLabel; name: string }> = [
  { label: 'Pathogen', name: 'Pathogen' },
  { label: 'ResistanceGene', name: 'Resistance gene' },
  { label: 'DrugClass', name: 'Drug class' },
  { label: 'Mechanism', name: 'Mechanism' },
]

export interface GraphCanvasProps {
  filters: QueryFilters
  isReady: boolean
  graphState: GraphStateApi
  expansion: NodeExpansionApi
  layout: LayoutMode
  onLayoutChange: (layout: LayoutMode) => void
  displayOptions: GraphDisplayOptions
}

interface HierarchicalLimitNoticeProps {
  nodeCount: number
  onLayoutChange: (layout: LayoutMode) => void
}

function HierarchicalLimitNotice({ nodeCount, onLayoutChange }: HierarchicalLimitNoticeProps) {
  const [isDismissed, setIsDismissed] = useState(false)

  if (isDismissed) {
    return null
  }

  return (
    <Banner variant="info" hasIcon isCloseable onClose={() => setIsDismissed(true)}>
      <Banner.Description>
        Hierarchical layout is paused above {HIERARCHICAL_NODE_LIMIT} nodes. This graph has{' '}
        {nodeCount} nodes, so force-directed layout is being used.
      </Banner.Description>
      <Banner.Actions>
        <TextButton size="small" onClick={() => onLayoutChange('circular')}>
          Switch to circular
        </TextButton>
      </Banner.Actions>
    </Banner>
  )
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

export function GraphCanvas({
  filters,
  isReady,
  graphState,
  expansion,
  layout,
  onLayoutChange,
  displayOptions,
}: GraphCanvasProps) {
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
    () => Array.from(nodes.values(), (node) => toNvlNode(node, { selectedNodeId })),
    [nodes, selectedNodeId],
  )
  const nvlRelationships = useMemo<Relationship[]>(
    () => Array.from(relationships.values(), (rel) => toNvlRelationship(rel, filters)),
    [filters, relationships],
  )
  const useWebGL = nodes.size > CANVAS_NODE_LIMIT
  const effectiveLayout =
    layout === 'hierarchical' && nodes.size > HIERARCHICAL_NODE_LIMIT ? 'forceDirected' : layout
  const geneFamilyByNodeId = useMemo(() => {
    const families = new Map<string, string>()

    for (const node of nodes.values()) {
      const geneFamily = node.properties.geneFamily
      if (
        node.label === 'ResistanceGene' &&
        typeof geneFamily === 'string' &&
        geneFamily.trim().length > 0
      ) {
        families.set(node.id, geneFamily)
      }
    }

    return families
  }, [nodes])
  const clusterBy = useCallback(
    (nodeId: string) => geneFamilyByNodeId.get(nodeId),
    [geneFamilyByNodeId],
  )
  const activeClusterBy = displayOptions.groupByGeneFamily ? clusterBy : null
  const layoutOptions = useMemo<LayoutOptions>(() => {
    if (effectiveLayout !== 'hierarchical') {
      return EMPTY_LAYOUT_OPTIONS
    }

    return {
      direction: 'right',
      packing: 'bin',
      ...(activeClusterBy === null ? {} : { clusterBy: activeClusterBy }),
    }
  }, [activeClusterBy, effectiveLayout])
  const nvlOptions = useMemo<NvlOptions>(
    () => ({
      layout: effectiveLayout,
      layoutOptions,
      renderer: useWebGL ? 'webgl' : 'canvas',
      disableWebWorkers: true,
      disableTelemetry: true,
    }),
    [effectiveLayout, useWebGL, layoutOptions],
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
        <SegmentedControl<LayoutMode>
          size="small"
          hasOnlyIcons
          className="layout-controls"
          selected={effectiveLayout}
          onChange={onLayoutChange}
          htmlAttributes={{ 'aria-label': 'Graph layout' }}
        >
          <SegmentedControl.Item
            value="forceDirected"
            description="Force-directed"
            isDisabled={!isReady || nodes.size === 0}
          >
            <ConnectedNodesOutlineIcon />
          </SegmentedControl.Item>
          <SegmentedControl.Item
            value="hierarchical"
            description="Hierarchical"
            isDisabled={!isReady || nodes.size === 0}
          >
            <HierarchyOutlineIcon />
          </SegmentedControl.Item>
          <SegmentedControl.Item
            value="circular"
            description="Circular"
            isDisabled={!isReady || nodes.size === 0}
          >
            <CircleIcon />
          </SegmentedControl.Item>
        </SegmentedControl>
        <Divider orientation="vertical" />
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
        (layout === 'hierarchical' && nodes.size > HIERARCHICAL_NODE_LIMIT) ||
        initializationError !== null ||
        expansion.error !== null ||
        expansion.truncationNotice !== null) && (
        <div className="graph-notices">
          {layout === 'hierarchical' && nodes.size > HIERARCHICAL_NODE_LIMIT && (
            <HierarchicalLimitNotice
              key={`${layout}:${nodes.size}`}
              nodeCount={nodes.size}
              onLayoutChange={onLayoutChange}
            />
          )}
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
