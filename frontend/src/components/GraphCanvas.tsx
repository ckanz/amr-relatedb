import { useCallback, useMemo, useRef, useState } from 'react'
import NVL, { type ExternalCallbacks, type Node } from '@neo4j-nvl/base'
import { InteractiveNvlWrapper, type MouseEventCallbacks } from '@neo4j-nvl/react'
import { Box, Typography } from '@neo4j-ndl/react'
import { ShareOutlineIcon } from '@neo4j-ndl/react/icons'
import { toNvlNode, toNvlRelationship } from '../graph/nvlStyling'
import { useGraphLayout } from '../hooks/useGraphLayout'
import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import type { GraphDisplayOptions, LayoutMode, QueryFilters } from '../types/amr'
import { GraphControls } from './graph/GraphControls'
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
  emptyStateDescription = DEFAULT_EMPTY_STATE_DESCRIPTION,
}: GraphCanvasProps) {
  const { nodes, relationships, selectedNodeId, clear, setSelectedNodeId } = graphState
  const { expand, invalidate } = expansion
  const [initializationError, setInitializationError] = useState<Error | null>(null)
  const [zoom, setZoom] = useState(1)
  const nvlRef = useRef<NVL>(null)
  const renderer = zoom > 1 ? 'canvas' : 'webgl' as 'webgl' | 'canvas'
  const { effectiveLayout, nvlOptions: baseNvlOptions, useWebGL, isHierarchicalLimited } = useGraphLayout(
    nodes,
    layout,
    displayOptions.groupByGeneFamily,
    zoom,
  )
  const nvlOptions = { ...baseNvlOptions, renderer: renderer }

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
    nvlRef.current?.fit(Array.from(nodes.keys()))
  }, [nodes])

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
    invalidate()
    clear()
    setInitializationError(null)
  }, [clear, invalidate])

  const nvlNodes = useMemo<Node[]>(
    () => Array.from(nodes.values(), (node) => toNvlNode(node, { selectedNodeId })),
    [nodes, selectedNodeId],
  )
  const nvlRelationships = useMemo(() => {
    const allRels = Array.from(relationships.values())
    const harborsRels = allRels.filter(rel => rel.type === 'HARBORS')
    const nonHarborsRels = allRels.filter(rel => 
      rel.type === 'CONFERS_RESISTANCE' || rel.type === 'USES_MECHANISM'
    )
    
    const filteredHarborsNvl = harborsRels.map(rel => toNvlRelationship(rel, filters))
    const filteredNonHarborsNvl = nonHarborsRels.map(rel => toNvlRelationship(rel, filters))
    
    return { 
      all: allRels.map(rel => toNvlRelationship(rel, filters)), 
      harbors: filteredHarborsNvl, 
      nonHarbors: filteredNonHarborsNvl,
      hasHarbors: harborsRels.length > 0,
      hasNonHarbors: nonHarborsRels.length > 0,
      isDualPanel: harborsRels.length > 0 && nonHarborsRels.length > 0
    }
  }, [filters, relationships])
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
        {nvlRelationships.isDualPanel ? (
          <div className="graph-nvl-dual-panel">
            <InteractiveNvlWrapper
              ref={nvlRef}
              nodes={nvlNodes}
              rels={nvlRelationships.harbors}
              nvlOptions={nvlOptions}
              nvlCallbacks={nvlCallbacks}
              mouseEventCallbacks={mouseEventCallbacks}
              onInitializationError={(error: unknown) => {
                setInitializationError(error instanceof Error ? error : new Error(String(error)))
              }}
              className="graph-nvl harbors-panel"
            />
            <InteractiveNvlWrapper
              ref={nvlRef} // Note: Shared ref is used, relying on NVL internal logic to handle multiple instances sharing a single underlying state mechanism, or assuming the single ref handles the state globally.
              nodes={nvlNodes}
              rels={nvlRelationships.nonHarbors}
              nvlOptions={nvlOptions}
              nvlCallbacks={nvlCallbacks}
              mouseEventCallbacks={mouseEventCallbacks}
              onInitializationError={(error: unknown) => {
                setInitializationError(error instanceof Error ? error : new Error(String(error)))
              }}
              className="graph-nvl non-harbors-panel"
            />
          </div>
        ) : (
          <InteractiveNvlWrapper
            ref={nvlRef}
            nodes={nvlNodes}
            rels={nvlRelationships.all}
            nvlOptions={nvlOptions}
            nvlCallbacks={nvlCallbacks}
            mouseEventCallbacks={mouseEventCallbacks}
            onInitializationError={(error: unknown) => {
              setInitializationError(error instanceof Error ? error : new Error(String(error)))
            }}
            className="graph-nvl"
          />
        )}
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
      {nodes.size > 0 && <GraphLegend filters={filters} />}
      <GraphNotices
        layout={layout}
        nodeCount={nodes.size}
        isHierarchicalLimited={isHierarchicalLimited}
        useWebGL={useWebGL}
        initializationError={initializationError}
        onDismissInitializationError={() => setInitializationError(null)}
        expansion={expansion}
        onLayoutChange={onLayoutChange}
      />
    </section>
  )
}

export default GraphCanvas
