import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NVL, { type ExternalCallbacks, type Node } from '@neo4j-nvl/base'
import { InteractiveNvlWrapper, type MouseEventCallbacks } from '@neo4j-nvl/react'
import { Box, Typography } from '@neo4j-ndl/react'
import { ShareOutlineIcon } from '@neo4j-ndl/react/icons'
import { computePathogenPinMap } from '../graph/pathogenAnchors'
import { toNvlNode, toNvlRelationship } from '../graph/nvlStyling'
import { useGraphLayout } from '../hooks/useGraphLayout'
import { useVisibleGraph } from '../hooks/useVisibleGraph'
import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import type { GraphDisplayOptions, LayoutMode, QueryFilters } from '../types/amr'
import { GraphControls } from './graph/GraphControls'
import { GraphLayerBar } from './graph/GraphLayerBar'
import { GraphLegend } from './graph/GraphLegend'
import { GraphNotices } from './graph/GraphNotices'

export { HIERARCHICAL_NODE_LIMIT } from '../graph/layoutConstants'

export interface GraphCanvasProps {
  filters: QueryFilters
  isReady: boolean
  graphState: GraphStateApi
  expansion: NodeExpansionApi
  layout: LayoutMode
  onLayoutChange: (layout: LayoutMode) => void
  displayOptions: GraphDisplayOptions
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
  /** IDs (e.g. a searched gene or hub) that layer toggles must never hide. */
  protectedNodeIds?: ReadonlySet<string> | ReadonlyArray<string>
  emptyStateDescription?: string
}

const DEFAULT_EMPTY_STATE_DESCRIPTION =
  'Choose a curated view or search the graph to start tracing relationships between pathogens, genes, and drug classes.'

export function GraphCanvas({
  filters,
  isReady,
  graphState,
  expansion,
  layout,
  onLayoutChange,
  displayOptions,
  onDisplayOptionsChange,
  protectedNodeIds,
  emptyStateDescription = DEFAULT_EMPTY_STATE_DESCRIPTION,
}: GraphCanvasProps) {
  const { nodes, relationships, selectedNodeId, clear, setSelectedNodeId } = graphState
  const { expand, invalidate } = expansion
  const [initializationError, setInitializationError] = useState<Error | null>(null)
  const [zoom, setZoom] = useState(1)
  const nvlRef = useRef<NVL>(null)
  // Signature of the node ids last auto-fitted, so drag-induced layout reheats don't refit.
  const fittedNodeSignatureRef = useRef<string | null>(null)
  const visibleGraph = useVisibleGraph(
    nodes,
    relationships,
    filters,
    displayOptions,
    protectedNodeIds,
  )
  const { nodes: visibleNodes, relationships: visibleRelationships } = visibleGraph
  const { effectiveLayout, nvlOptions, isHierarchicalLimited } = useGraphLayout(
    visibleNodes,
    layout,
    displayOptions.groupByGeneFamily,
    zoom,
    nodes,
  )
  const { pinMap, isAutoUnpinned } = useMemo(
    () =>
      computePathogenPinMap(
        Array.from(visibleNodes.values()),
        effectiveLayout === 'forceDirected' && displayOptions.pinPathogens,
      ),
    [visibleNodes, effectiveLayout, displayOptions.pinPathogens],
  )
  const pathogenCount = useMemo(
    () => Array.from(visibleNodes.values()).filter((node) => node.label === 'Pathogen').length,
    [visibleNodes],
  )
  const layerCounts = useMemo(() => {
    let drugClasses = 0
    let mechanisms = 0
    for (const node of nodes.values()) {
      if (node.label === 'DrugClass') drugClasses += 1
      else if (node.label === 'Mechanism') mechanisms += 1
    }
    return { drugClasses, mechanisms }
  }, [nodes])

  // Keep tracked zoom in sync so the renderer follows NVL's actual viewport scale.
  // renderer switches never reset node positions (retainPositions = true).
  const syncZoom = useCallback(() => {
    const scale = nvlRef.current?.getScale()
    if (scale !== undefined && Number.isFinite(scale)) {
      setZoom(scale)
    }
  }, [])

  const handleZoomAndPan = useCallback((zoomLevel: number) => {
    if (Number.isFinite(zoomLevel)) {
      setZoom(zoomLevel)
    }
  }, [])

  const mouseEventCallbacks = useMemo<MouseEventCallbacks>(
    () => ({
      onNodeClick: (node) => setSelectedNodeId(node.id),
      onCanvasClick: () => setSelectedNodeId(null),
      onNodeDoubleClick: (node: Node) => expand(node.id),
      onZoomAndPan: handleZoomAndPan,
      onPan: true,
      onDrag: true,
      onHover: true,
    }),
    [expand, setSelectedNodeId, handleZoomAndPan],
  )

  const handleFit = useCallback(() => {
    nvlRef.current?.fit(Array.from(visibleNodes.keys()))
  }, [visibleNodes])

  const handleZoom = useCallback((factor: number) => {
    const nvl = nvlRef.current
    const currentScale = nvl?.getScale()
    if (nvl !== null && currentScale !== undefined) {
      const nextZoom = currentScale * factor
      nvl.setZoom(nextZoom)
      setZoom(nextZoom)
    }
  }, [])

  const handleClear = useCallback(() => {
    fittedNodeSignatureRef.current = null
    invalidate()
    clear()
    setInitializationError(null)
  }, [clear, invalidate])

  // NVL only honors coordinates through `setNodePositions`; `x`/`y` on node inputs are ignored. The wrapper's node diff skips keys that disappear, so
  // unpinned pathogens carry an explicit `pinned: false` to release a previous pin.
  const nvlNodes = useMemo<Node[]>(
    () =>
      Array.from(visibleNodes.values(), (node) => {
        const pinPosition = pinMap.get(node.id)
        const nvlNode = toNvlNode(node, { selectedNodeId, pinPosition })
        return pinPosition === undefined && node.label === 'Pathogen'
          ? { ...nvlNode, pinned: false }
          : nvlNode
      }),
    [visibleNodes, selectedNodeId, pinMap],
  )
  const pinnedPositions = useMemo<Node[]>(
    () => Array.from(pinMap, ([id, { x, y }]) => ({ id, x, y })),
    [pinMap],
  )
  // The wrapper's `positions` prop would not wake a settled force layout, so apply the anchors
  // here with `updateLayout`. Child effects run first, so the nodes are already in NVL.
  useEffect(() => {
    if (pinnedPositions.length > 0) {
      nvlRef.current?.setNodePositions(pinnedPositions, true)
    }
  }, [pinnedPositions])
  const nvlRelationships = useMemo(
    () => Array.from(visibleRelationships.values(), (rel) => toNvlRelationship(rel, filters)),
    [filters, visibleRelationships],
  )
  const nvlCallbacks = useMemo<ExternalCallbacks>(
    () => ({
      onLayoutDone: () => {
        const nvl = nvlRef.current
        if (nvl === null) {
          return
        }

        const nodeIds = nvl.getNodes().map((node) => node.id)
        if (nodeIds.length === 0) {
          return
        }

        // Force-directed drags reheat the layout, which fires `onLayoutDone` mid-drag.
        // Refitting then would move the viewport out from under the cursor, so only fit
        // when the set of nodes actually changed (new graph, expansion, removal).
        const signature = [...nodeIds].sort().join('\u0000')
        if (fittedNodeSignatureRef.current === signature) {
          return
        }

        fittedNodeSignatureRef.current = signature
        nvl.fit(nodeIds)
      },
      onError: (renderError) => {
        setInitializationError(
          renderError instanceof Error ? renderError : new Error(String(renderError)),
        )
      },
      onZoomTransitionDone: syncZoom,
      onWebGLContextLost: () => {
        nvlRef.current?.restart({ renderer: 'canvas' }, true)
      },
    }),
    [syncZoom],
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
        <Box
          className="graph-empty-state"
          padding="32"
          borderRadius="xl"
          htmlAttributes={{ role: 'status' }}
        >
          <Box className="empty-state-icon" padding="16" borderRadius="full">
            <ShareOutlineIcon aria-hidden="true" />
          </Box>
          <Typography as="h3" variant="title-3">
            A world of resistance to explore
          </Typography>
          <Typography variant="body-medium" className="empty-state-description">
            {emptyStateDescription}
          </Typography>
        </Box>
      )}
      <GraphControls
        isReady={isReady}
        nodeCount={nodes.size}
        effectiveLayout={effectiveLayout}
        onLayoutChange={onLayoutChange}
        onFit={handleFit}
        onZoom={handleZoom}
        onClear={handleClear}
      />
      {nodes.size > 0 && (
        <GraphLayerBar
          displayOptions={displayOptions}
          onDisplayOptionsChange={onDisplayOptionsChange}
          effectiveLayout={effectiveLayout}
          pathogenCount={pathogenCount}
          counts={layerCounts}
        />
      )}
      {nodes.size > 0 && <GraphLegend filters={filters} />}
      <GraphNotices
        layout={layout}
        nodeCount={visibleNodes.size}
        isHierarchicalLimited={isHierarchicalLimited}
        isPinningPaused={isAutoUnpinned}
        initializationError={initializationError}
        onDismissInitializationError={() => setInitializationError(null)}
        expansion={expansion}
        onLayoutChange={onLayoutChange}
      />
    </section>
  )
}

export default GraphCanvas
