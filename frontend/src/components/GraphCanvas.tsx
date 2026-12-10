import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NVL, {
  type ExternalCallbacks,
  type HitTargets,
  type Node,
  type Relationship,
} from '@neo4j-nvl/base'
import { InteractiveNvlWrapper, type MouseEventCallbacks } from '@neo4j-nvl/react'
import { Box, Typography } from '@neo4j-ndl/react'
import { FunnelIconOutline, ShareOutlineIcon } from '@neo4j-ndl/react/icons'
import { computePathogenPinMap } from '../graph/pathogenAnchors'
import { collectBackdropLandmarks } from '../graph/pathogenBackdrop'
import { getHoverHighlightNodeIds, NODE_HOVER_DEBOUNCE_MS } from '../graph/nodeHover'
import { toNvlNode, toNvlRelationship } from '../graph/nvlStyling'
import { useGraphLayout } from '../hooks/useGraphLayout'
import { useVisibleGraph } from '../hooks/useVisibleGraph'
import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import type { GraphDisplayOptions, LayoutMode, QueryFilters } from '../types/amr'
import { GraphBackdrop, type GraphBackdropHandle, type NvlViewportSnapshot } from './graph/GraphBackdrop'
import { GraphControls } from './graph/GraphControls'
import { GraphKey, type GraphKeyCounts } from './graph/GraphKey'
import { GraphNotices } from './graph/GraphNotices'
import { NodeHoverTooltip } from './graph/NodeHoverTooltip'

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

/** Hover target tracked while the debounce timer runs: node id plus pointer coordinates. */
interface NodeHoverTarget {
  id: string
  x: number
  y: number
}

/**
 * Extracts the hovered node's id from NVL's hover callback. Relationships (which carry
 * `from`/`to`) and empty hovers return null so only node hovers open the tooltip.
 */
function hoveredNodeId(element: Node | Relationship | undefined): string | null {
  if (element === undefined || 'from' in element) {
    return null
  }

  return element.id
}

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
  const nvlRef = useRef<NVL>(null)
  // NVL requires the minimap element to exist before it creates the graph instance.
  const [minimapContainer, setMinimapContainer] = useState<HTMLDivElement | null>(null)
  // Backdrop mural handle: pan/zoom events repaint it imperatively, without re-rendering.
  const backdropRef = useRef<GraphBackdropHandle>(null)
  // Signature of the node ids last auto-fitted, so drag-induced layout reheats don't refit.
  const fittedNodeSignatureRef = useRef<string | null>(null)
  // Node hover debounce: the pending timer, the node currently under the pointer, and the
  // latest pointer coordinates (NVL reports hover on every mouse move).
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoveredNodeIdRef = useRef<string | null>(null)
  const hoverPointerRef = useRef({ x: 0, y: 0 })
  const [nodeHover, setNodeHover] = useState<NodeHoverTarget | null>(null)
  // Highlighting follows the pointer immediately; the text tooltip still waits for the dwell.
  const [hoverHighlightNodeId, setHoverHighlightNodeId] = useState<string | null>(null)
  const visibleGraph = useVisibleGraph(
    nodes,
    relationships,
    filters,
    displayOptions,
    protectedNodeIds,
  )
  const { nodes: visibleNodes, relationships: visibleRelationships } = visibleGraph
  const { nvlOptions } = useGraphLayout(layout, minimapContainer)
  // Pinning is always active in the force-directed layout, with no cap on how many
  // pathogens can be pinned.
  const pinMap = useMemo(
    () => computePathogenPinMap(Array.from(visibleNodes.values()), layout === 'forceDirected'),
    [visibleNodes, layout],
  )
  // Pinned pathogens become map landmarks: their names are painted on the backdrop.
  const backdropLandmarks = useMemo(
    () => collectBackdropLandmarks(visibleNodes, pinMap),
    [visibleNodes, pinMap],
  )
  const hoverHighlightIds = useMemo(() => {
    if (hoverHighlightNodeId === null) {
      return null
    }
    const hoveredNode = visibleNodes.get(hoverHighlightNodeId)
    return hoveredNode === undefined
      ? null
      : getHoverHighlightNodeIds(hoveredNode, visibleNodes, visibleRelationships)
  }, [hoverHighlightNodeId, visibleNodes, visibleRelationships])
  const keyCounts = useMemo<GraphKeyCounts>(() => {
    const counts: GraphKeyCounts = {
      pathogens: 0,
      resistanceGenes: 0,
      drugClasses: 0,
      mechanisms: 0,
    }
    for (const node of nodes.values()) {
      if (node.label === 'Pathogen') counts.pathogens += 1
      else if (node.label === 'ResistanceGene') counts.resistanceGenes += 1
      else if (node.label === 'DrugClass') counts.drugClasses += 1
      else if (node.label === 'Mechanism') counts.mechanisms += 1
    }
    return counts
  }, [nodes])

  const cancelHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }, [])

  /** Cancels any pending hover timer and hides an open tooltip immediately. */
  const hideNodeHover = useCallback(() => {
    cancelHoverTimer()
    hoveredNodeIdRef.current = null
    setHoverHighlightNodeId(null)
    setNodeHover(null)
  }, [cancelHoverTimer])

  // A node must stay under the pointer for the full debounce before the text tooltip mounts,
  // so fast cursor sweeps never show stale details. Re-hovers of the same node keep the
  // original timer; leaving the node (or hitting a relationship) cancels it right away.
  const handleNodeHover = useCallback(
    (element: Node | Relationship | undefined, _hitElements: HitTargets, event: MouseEvent) => {
      const id = hoveredNodeId(element)
      hoverPointerRef.current = { x: event.clientX, y: event.clientY }
      if (id === hoveredNodeIdRef.current) {
        return
      }

      cancelHoverTimer()
      hoveredNodeIdRef.current = id
      setHoverHighlightNodeId(id)
      if (id === null) {
        setNodeHover(null)
        return
      }

      hoverTimerRef.current = setTimeout(() => {
        hoverTimerRef.current = null
        setNodeHover({ id, x: hoverPointerRef.current.x, y: hoverPointerRef.current.y })
      }, NODE_HOVER_DEBOUNCE_MS)
    },
    [cancelHoverTimer],
  )

  // Drop the pending timer when the component unmounts.
  useEffect(() => cancelHoverTimer, [cancelHoverTimer])

  // A layer toggle or graph replacement can hide the hovered node. Clear both the highlight
  // and tooltip after the visible graph commits, without mutating refs during render.
  useEffect(() => {
    const id = hoveredNodeIdRef.current
    if (id !== null && !visibleNodes.has(id)) {
      hoveredNodeIdRef.current = null
      setHoverHighlightNodeId(null)
      setNodeHover(null)
    }
  }, [visibleNodes])

  // The mural is repainted imperatively so viewport changes never re-render the tree.
  // Callbacks that report a viewport pass it through: NVL applies `setZoomAndPan` on its
  // next animation frame, so reading `getScale`/`getPan` synchronously would paint the
  // previous frame and the names would lag (or never move for a single wheel notch).
  const repaintBackdrop = useCallback((viewport?: NvlViewportSnapshot) => {
    backdropRef.current?.repaint(viewport)
  }, [])
  const getBackdropViewport = useCallback((): NvlViewportSnapshot | null => {
    const nvl = nvlRef.current
    if (nvl === null) {
      return null
    }

    // NVL exposes the ref before its controller has a viewport, so `getPan()` returns
    // null (despite its type) until the first layout/fit. Leave the mural untouched
    // until both pan and zoom are real numbers.
    const pan = nvl.getPan() as { x: number; y: number } | null | undefined
    const zoom = nvl.getScale()
    if (pan === null || pan === undefined || !Number.isFinite(zoom)) {
      return null
    }

    return { zoom, panX: pan.x, panY: pan.y }
  }, [])

  const mouseEventCallbacks = useMemo<MouseEventCallbacks>(
    () => ({
      onNodeClick: (node) => setSelectedNodeId(node.id),
      onCanvasClick: () => {
        hideNodeHover()
        setSelectedNodeId(null)
      },
      onNodeDoubleClick: (node: Node) => expand(node.id),
      // Panning, dragging, and zooming move the graph under the pointer, so any pending
      // or open hover tooltip is dropped immediately. Pan and zoom callbacks carry the
      // final viewport values; use them so the mural does not paint one frame behind.
      onPan: (pan) => {
        hideNodeHover()
        // Panning never changes the zoom, so the committed NVL scale is current.
        const viewport = getBackdropViewport()
        if (viewport !== null) {
          repaintBackdrop({ zoom: viewport.zoom, panX: pan.x, panY: pan.y })
        }
      },
      onDrag: () => {
        hideNodeHover()
      },
      onZoomAndPan: (zoom, panX, panY) => {
        hideNodeHover()
        repaintBackdrop({ zoom, panX, panY })
      },
      onHover: handleNodeHover,
    }),
    [expand, getBackdropViewport, handleNodeHover, hideNodeHover, repaintBackdrop, setSelectedNodeId],
  )

  const handleFit = useCallback(() => {
    nvlRef.current?.fit(Array.from(visibleNodes.keys()))
  }, [visibleNodes])

  const handleZoom = useCallback((factor: number) => {
    // Read the live scale directly: no zoom state is kept, so re-renders never
    // depend on the viewport scale.
    const scale = nvlRef.current?.getScale()
    if (nvlRef.current !== null && scale !== undefined) {
      nvlRef.current.setZoom(scale * factor)
    }
  }, [])

  const handleClear = useCallback(() => {
    fittedNodeSignatureRef.current = null
    hideNodeHover()
    invalidate()
    clear()
    setInitializationError(null)
  }, [clear, hideNodeHover, invalidate])

  // NVL only honors coordinates through `setNodePositions`; `x`/`y` on node inputs are ignored. The wrapper's node diff skips keys that disappear, so
  // unpinned pathogens carry an explicit `pinned: false` to release a previous pin.
  const nvlNodes = useMemo<Node[]>(
    () =>
      Array.from(visibleNodes.values(), (node) => {
        const pinPosition = pinMap.get(node.id)
        const nvlNode = toNvlNode(node, {
          selectedNodeId,
          pinPosition,
          dimmed: hoverHighlightIds !== null && !hoverHighlightIds.has(node.id),
        })
        return pinPosition === undefined && node.label === 'Pathogen'
          ? { ...nvlNode, pinned: false }
          : nvlNode
      }),
    [visibleNodes, selectedNodeId, pinMap, hoverHighlightIds],
  )
  const pinnedPositions = useMemo<Node[]>(
    () => Array.from(pinMap, ([id, { x, y }]) => ({ id, x, y })),
    [pinMap],
  )
  // The wrapper's `positions` prop would not wake a settled force layout, so apply the anchors
  // here with `updateLayout`. Child effects run first, so the nodes are already in NVL.
  // The minimap dependency reapplies anchors after its callback ref allows deferred NVL creation.
  useEffect(() => {
    if (pinnedPositions.length > 0) {
      nvlRef.current?.setNodePositions(pinnedPositions, true)
    }
  }, [pinnedPositions, minimapContainer])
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
        // The fit changes the viewport, so the mural must follow the new pan and zoom.
        repaintBackdrop()
      },
      onZoomTransitionDone: () => {
        // Toolbar zoom and fit animate the viewport; repaint once the transition ends.
        repaintBackdrop()
      },
      onError: (renderError) => {
        setInitializationError(
          renderError instanceof Error ? renderError : new Error(String(renderError)),
        )
      },
      onWebGLContextLost: () => {
        nvlRef.current?.restart({ renderer: 'webgl' }, true)
      },
    }),
    [repaintBackdrop],
  )

  const hasRenderableGraph = nodes.size > 0 && visibleNodes.size > 0

  const hoveredVisibleNode = nodeHover === null ? undefined : visibleNodes.get(nodeHover.id)
  // Layer toggles, filters, and graph replacements can drop the hovered node from the
  // visible graph. Prune the stale hover target while rendering (the documented
  // "adjust state when a prop changes" pattern) so the tooltip cannot linger or
  // reappear if the node is hidden and later shown again without a fresh hover.
  const [prunedVisibleNodes, setPrunedVisibleNodes] = useState(visibleNodes)
  if (prunedVisibleNodes !== visibleNodes) {
    setPrunedVisibleNodes(visibleNodes)
    if (nodeHover !== null && !visibleNodes.has(nodeHover.id)) {
      setNodeHover(null)
    }
  }

  return (
    <section className="graph-canvas" aria-label="AMR graph canvas">
      <div className="graph-nvl-container">
        {/* Pathogen-name mural behind the graph; painted imperatively on pan and zoom. */}
        {backdropLandmarks.length > 0 && (
          <GraphBackdrop ref={backdropRef} landmarks={backdropLandmarks} getViewport={getBackdropViewport} />
        )}
        {/* Unmounting on an empty graph clears the WebGL framebuffer, so a cleared
            graph cannot stay visible underneath the empty state. */}
        {hasRenderableGraph && (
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
        )}
      </div>

      {hasRenderableGraph && (
        <div ref={setMinimapContainer} className="graph-minimap" aria-label="Graph minimap" />
      )}

      {nodeHover !== null && hoveredVisibleNode !== undefined && (
        <NodeHoverTooltip
          node={hoveredVisibleNode}
          nodes={visibleNodes}
          relationships={visibleRelationships}
          filters={filters}
          pointerX={nodeHover.x}
          pointerY={nodeHover.y}
        />
      )}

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
      {isReady && nodes.size > 0 && visibleNodes.size === 0 && (
        <Box
          className="graph-empty-state"
          padding="32"
          borderRadius="xl"
          htmlAttributes={{ role: 'status' }}
        >
          <Box className="empty-state-icon" padding="16" borderRadius="full">
            <FunnelIconOutline aria-hidden="true" />
          </Box>
          <Typography as="h3" variant="title-3">
            No nodes match the current layers or filters
          </Typography>
          <Typography variant="body-medium" className="empty-state-description">
            Re-enable a layer in the graph key or clear the active filters to bring nodes back
            into view.
          </Typography>
        </Box>
      )}
      <GraphControls
        isReady={isReady}
        nodeCount={nodes.size}
        effectiveLayout={layout}
        onLayoutChange={onLayoutChange}
        onFit={handleFit}
        onZoom={handleZoom}
        onClear={handleClear}
      />
      {nodes.size > 0 && (
        <GraphKey
          displayOptions={displayOptions}
          onDisplayOptionsChange={onDisplayOptionsChange}
          filters={filters}
          counts={keyCounts}
        />
      )}
      <GraphNotices
        initializationError={initializationError}
        onDismissInitializationError={() => setInitializationError(null)}
        expansion={expansion}
      />
    </section>
  )
}

export default GraphCanvas
