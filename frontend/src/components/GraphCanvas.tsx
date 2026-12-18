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
import {
  BACKDROP_DEFAULT_NODE_WORLD_RADIUS,
  type BackdropNodeSnapshot,
} from '../graph/backdrop/pipeline'
import type { BackdropRelationship } from '../graph/backdrop/namePlacement'
import {
  createRepaintScheduler,
  type RepaintScheduler,
} from '../graph/backdrop/repaintScheduler'
import { getHoverHighlightNodeIds, NODE_HOVER_DEBOUNCE_MS } from '../graph/nodeHover'
import { toNvlNode, toNvlRelationship } from '../graph/nvlStyling'
import { GRAPH_MAX_ZOOM, useGraphLayout } from '../hooks/useGraphLayout'
import {
  HOVER_DIM_ANIMATION_MAX_ELEMENTS,
  useHoverDimTransition,
} from '../hooks/useHoverDimTransition'
import { useVisibleGraph } from '../hooks/useVisibleGraph'
import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import type { GraphDisplayOptions, LayoutMode, QueryFilters } from '../types/amr'
import type { AppTheme } from '../theme'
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
  /**
   * IDs of the view's subject (focused or compared pathogens and antibiotics). Layer
   * toggles still hide them; automatic clean-up of nodes left without links never does.
   */
  protectedNodeIds?: ReadonlySet<string> | ReadonlyArray<string>
  emptyStateDescription?: string
  /** Active app theme, used for canvas-native colours such as the minimap viewport outline. */
  theme: AppTheme
}

const DEFAULT_EMPTY_STATE_DESCRIPTION =
  'Choose a curated view or search the graph to start tracing relationships between pathogens, genes, and drug classes.'

/** Singular/plural nouns used in the legend's focus summary, per node label. */
const FOCUS_NOUNS = {
  Pathogen: ['pathogen', 'pathogens'],
  DrugClass: ['antibiotic', 'antibiotics'],
  ResistanceGene: ['resistance gene', 'resistance genes'],
  Mechanism: ['mechanism', 'mechanisms'],
} as const

/** Empty node snapshot map returned before NVL is initialized (names wait for positions). */
const NO_BACKDROP_NODES: ReadonlyMap<string, BackdropNodeSnapshot> = new Map()

/** Continuous repaint reason while NVL animates a toolbar fit or zoom transition. */
const ZOOM_TRANSITION_REASON = 'zoom-transition'
/**
 * Fallback that stops the zoom-transition follow loop when `onZoomTransitionDone` never
 * fires (e.g. a transition NVL cancels silently).
 */
const ZOOM_TRANSITION_TIMEOUT_MS = 1000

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
  theme,
}: GraphCanvasProps) {
  const { nodes, relationships, selectedNodeId, clear, setSelectedNodeId } = graphState
  const { invalidate } = expansion
  const [initializationError, setInitializationError] = useState<Error | null>(null)
  const nvlRef = useRef<NVL>(null)
  // NVL requires the minimap element to exist before it creates the graph instance.
  const [minimapContainer, setMinimapContainer] = useState<HTMLDivElement | null>(null)
  // The mural is repainted imperatively so viewport changes never re-render the tree.
  // All repaint triggers funnel through the scheduler below, which coalesces them into
  // at most one paint per animation frame and keeps painting every frame while NVL is
  // animating the viewport (toolbar fit/zoom). The backdrop never follows node movement.
  const backdropRef = useRef<GraphBackdropHandle>(null)
  // Timeout that stops the zoom-transition follow loop if `onZoomTransitionDone` never
  // fires.
  const zoomTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Signature of the node ids last auto-fitted, so layout restarts that keep the node
  // set (e.g. re-applying the pathogen pins after a layout switch) don't refit.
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
  const { nvlOptions } = useGraphLayout(layout, minimapContainer, theme)
  // NVL reads its styling at construction; restart with the new overlay colour when the
  // app theme flips so the minimap viewport outline stays visible on the new background.
  const previousThemeRef = useRef(theme)
  useEffect(() => {
    if (previousThemeRef.current === theme) {
      return
    }
    previousThemeRef.current = theme
    if (typeof nvlRef.current?.restart === 'function') {
      nvlRef.current.restart({ styling: nvlOptions.styling }, true)
    }
  }, [theme, nvlOptions.styling])
  // Pinning is always active in the force-directed layout, with no cap on how many
  // pathogens can be pinned. The ring radius uses the full loaded graph size so layer
  // toggles that hide nodes never move the pinned anchors.
  const totalNodeCount = nodes.size
  const pinMap = useMemo(
    () =>
      computePathogenPinMap(
        Array.from(visibleNodes.values()),
        layout === 'forceDirected',
        totalNodeCount,
      ),
    [visibleNodes, layout, totalNodeCount],
  )
  // Pinned pathogens become map landmarks with metadata from the same visible subgraph.
  const backdropLandmarks = useMemo(
    () => collectBackdropLandmarks(visibleNodes, pinMap, visibleRelationships, filters),
    [visibleNodes, pinMap, visibleRelationships, filters],
  )
  // The backdrop's cluster assignment runs over the visible relationships.
  const clusterRelationships = useMemo<BackdropRelationship[]>(
    () =>
      Array.from(visibleRelationships.values(), (relationship) => ({
        source: relationship.from,
        target: relationship.to,
      })),
    [visibleRelationships],
  )
  // Identity of the map the backdrop names belong to: loaded and visible nodes,
  // visible relationship endpoints, pinned pathogen positions, and layout mode.
  // Names are placed once per key when the layout settles and never move while unchanged.
  const backdropPlacementKey = useMemo(() => {
    const pins = Array.from(pinMap, ([id, { x, y }]) => `${id}@${x},${y}`).sort()
    const visibleNodeIds = [...visibleNodes.keys()].sort().join('\u0001')
    const visibleRelationshipEndpoints = clusterRelationships
      .map(({ source, target }) => [source, target].sort().join('\u0000'))
      .sort()
      .join('\u0001')
    return [
      layout,
      pins.join('\u0001'),
      [...nodes.keys()].sort().join('\u0001'),
      visibleNodeIds,
      visibleRelationshipEndpoints,
    ].join('\u0002')
  }, [layout, pinMap, nodes, visibleNodes, clusterRelationships])
  const hoverHighlightIds = useMemo(() => {
    if (hoverHighlightNodeId === null) {
      return null
    }
    const hoveredNode = visibleNodes.get(hoverHighlightNodeId)
    return hoveredNode === undefined
      ? null
      : getHoverHighlightNodeIds(hoveredNode, visibleNodes, visibleRelationships)
  }, [hoverHighlightNodeId, visibleNodes, visibleRelationships])
  // Ease the de-emphasis in and out rather than snapping between opacities. Every fade
  // level re-styles each dimmed element, so large graphs snap instead.
  const { highlightIds: dimHighlightIds, dimOpacity } = useHoverDimTransition(hoverHighlightIds, {
    animate: visibleNodes.size + visibleRelationships.size <= HOVER_DIM_ANIMATION_MAX_ELEMENTS,
  })
  // The focused entities are the query's protected IDs (focused or compared pathogens,
  // antibiotics, or the efflux mechanism); summarise those present in the loaded graph.
  const focusSummary = useMemo(() => {
    const counts = new Map<string, number>()
    for (const id of protectedNodeIds ?? []) {
      const label = nodes.get(id)?.label
      if (label !== undefined) {
        counts.set(label, (counts.get(label) ?? 0) + 1)
      }
    }
    const [entry] = [...counts.entries()].sort((a, b) => b[1] - a[1])
    if (entry === undefined) {
      return null
    }
    const [label, count] = entry
    const noun = FOCUS_NOUNS[label as keyof typeof FOCUS_NOUNS] ?? ['node', 'nodes']
    return count === 1 ? `Focused on 1 ${noun[0]}` : `Comparing ${count} ${noun[1]}`
  }, [protectedNodeIds, nodes])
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

  const getBackdropViewport = useCallback((): NvlViewportSnapshot | null => {
    const nvl = nvlRef.current
    if (nvl === null) {
      // With no NVL instance (empty graph, or every node filtered out) the world-space
      // grid still paints from a resting viewport, so the canvas keeps its texture
      // behind the empty-state card instead of going blank.
      return { zoom: window.devicePixelRatio || 1, panX: 0, panY: 0 }
    }

    // NVL exposes the ref before its controller has a viewport, so `getPan()` returns
    // null (despite its type) until the first layout/fit — and substitute refs (e.g.
    // test doubles) may not implement the viewport accessors at all. Leave the
    // backdrop untouched until both pan and zoom are real numbers.
    if (typeof nvl.getPan !== 'function' || typeof nvl.getScale !== 'function') {
      return null
    }

    const pan = nvl.getPan() as { x: number; y: number } | null | undefined
    const zoom = nvl.getScale()
    if (pan === null || pan === undefined || !Number.isFinite(zoom)) {
      return null
    }

    return { zoom, panX: pan.x, panY: pan.y }
  }, [])

  // One repaint scheduler for every backdrop trigger. It lives behind a ref and is
  // created in an effect (so React StrictMode remounts get a fresh instance after the
  // previous one was disposed); the paint callback reads the backdrop handle ref and
  // the viewport reader reads the NVL ref, so both stay current without recreating it.
  const repaintSchedulerRef = useRef<RepaintScheduler<NvlViewportSnapshot> | null>(null)
  useEffect(() => {
    const scheduler = createRepaintScheduler<NvlViewportSnapshot>({
      paint: (viewport) => backdropRef.current?.repaint(viewport),
      getViewport: () => getBackdropViewport(),
    })
    repaintSchedulerRef.current = scheduler
    // Child effects run first, so the backdrop's mount-time request found no scheduler;
    // paint the first frame now.
    scheduler.request()

    // Cancels pending repaint frames and the zoom-transition fallback timeout, so
    // nothing paints onto a detached backdrop.
    return () => {
      if (zoomTransitionTimerRef.current !== null) {
        clearTimeout(zoomTransitionTimerRef.current)
        zoomTransitionTimerRef.current = null
      }
      repaintSchedulerRef.current = null
      scheduler.dispose()
    }
  }, [getBackdropViewport])

  // The mural is repainted imperatively so viewport changes never re-render the tree.
  // Callbacks that report a viewport pass it through: NVL applies `setZoomAndPan` on its
  // next animation frame, so reading `getScale`/`getPan` synchronously would paint the
  // previous frame and the names would lag (or never move for a single wheel notch).
  // Every request goes through the repaint scheduler, which coalesces them into at most
  // one paint per animation frame (last explicit viewport wins).
  const repaintBackdrop = useCallback((viewport?: NvlViewportSnapshot) => {
    repaintSchedulerRef.current?.request(viewport)
  }, [])

  /**
   * Stops the zoom-transition follow loop and repaints once from the settled viewport.
   * Safe to call even when no transition was started.
   */
  const endZoomTransitionFollow = useCallback(() => {
    if (zoomTransitionTimerRef.current !== null) {
      clearTimeout(zoomTransitionTimerRef.current)
      zoomTransitionTimerRef.current = null
    }
    const scheduler = repaintSchedulerRef.current
    if (scheduler === null) {
      return
    }

    scheduler.stopContinuous(ZOOM_TRANSITION_REASON)
    scheduler.request()
  }, [])

  /**
   * Starts following an animated viewport change (toolbar fit or zoom): the backdrop
   * repaints every frame from the live NVL viewport until the transition ends. A
   * timeout fallback stops the loop if `onZoomTransitionDone` never fires.
   */
  const beginZoomTransitionFollow = useCallback(() => {
    const scheduler = repaintSchedulerRef.current
    if (scheduler === null) {
      return
    }

    scheduler.startContinuous(ZOOM_TRANSITION_REASON)
    if (zoomTransitionTimerRef.current !== null) {
      clearTimeout(zoomTransitionTimerRef.current)
    }
    zoomTransitionTimerRef.current = setTimeout(() => {
      zoomTransitionTimerRef.current = null
      endZoomTransitionFollow()
    }, ZOOM_TRANSITION_TIMEOUT_MS)
  }, [endZoomTransitionFollow])

  // Node positions and radii, read once when the layout settles, so the backdrop can
  // place each pathogen name clear of the nodes where the layout actually put them.
  const getBackdropNodes = useCallback((): ReadonlyMap<string, BackdropNodeSnapshot> => {
    const nvl = nvlRef.current
    if (nvl === null) {
      return NO_BACKDROP_NODES
    }

    const nodes = new Map<string, BackdropNodeSnapshot>()
    for (const node of nvl.getNodePositions()) {
      if (typeof node.x === 'number' && typeof node.y === 'number') {
        nodes.set(node.id, {
          x: node.x,
          y: node.y,
          radius: node.size ?? BACKDROP_DEFAULT_NODE_WORLD_RADIUS,
        })
      }
    }

    return nodes
  }, [])

  const mouseEventCallbacks = useMemo<MouseEventCallbacks>(
    () => ({
      onNodeClick: (node) => setSelectedNodeId(node.id),
      onCanvasClick: () => {
        hideNodeHover()
        setSelectedNodeId(null)
      },
      // Panning and zooming move the graph under the pointer, so any pending or open
      // hover tooltip is dropped immediately. Both callbacks carry the final viewport
      // values; use them so the mural does not paint one frame behind.
      //
      // Node dragging and double-click expansion are intentionally not wired: node
      // positions are computed (pathogens pinned in a ring, the rest force-directed)
      // and expanding is only available through the Inspector's "Expand neighbors"
      // button. Omitting `onDrag`/`onNodeDoubleClick` also keeps the wrapper from
      // creating NVL's DragNodeInteraction and double-click handler at all.
      onPan: (pan) => {
        hideNodeHover()
        // Panning never changes the zoom, so the committed NVL scale is current.
        const viewport = getBackdropViewport()
        if (viewport !== null) {
          repaintBackdrop({ zoom: viewport.zoom, panX: pan.x, panY: pan.y })
        }
      },
      onZoomAndPan: (zoom, panX, panY) => {
        hideNodeHover()
        // NVL reports the requested zoom before applying maxZoom. Clamp both the NVL
        // viewport and the backdrop override so wheel/pinch zoom cannot exceed the limit.
        const clampedZoom = Math.min(zoom, GRAPH_MAX_ZOOM)
        if (clampedZoom !== zoom && typeof nvlRef.current?.setZoomAndPan === 'function') {
          nvlRef.current.setZoomAndPan(clampedZoom, panX, panY)
        }
        repaintBackdrop({ zoom: clampedZoom, panX, panY })
      },
      onHover: handleNodeHover,
    }),
    [getBackdropViewport, handleNodeHover, hideNodeHover, repaintBackdrop, setSelectedNodeId],
  )

  const handleFit = useCallback(() => {
    nvlRef.current?.fit(Array.from(visibleNodes.keys()))
    // The fit animates the viewport; follow it frame by frame until the transition
    // ends (see `endZoomTransitionFollow`).
    beginZoomTransitionFollow()
  }, [visibleNodes, beginZoomTransitionFollow])

  const handleZoom = useCallback(
    (factor: number) => {
      // Read the live scale directly: no zoom state is kept, so re-renders never
      // depend on the viewport scale.
      const scale = nvlRef.current?.getScale()
      if (nvlRef.current !== null && scale !== undefined) {
        const nextZoom = factor > 1 ? Math.min(GRAPH_MAX_ZOOM, scale * factor) : scale * factor
        nvlRef.current.setZoom(nextZoom)
        // `setZoom` animates the viewport; follow it frame by frame.
        beginZoomTransitionFollow()
      }
    },
    [beginZoomTransitionFollow],
  )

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
          dimmed: dimHighlightIds !== null && !dimHighlightIds.has(node.id),
          dimOpacity,
        })
        return pinPosition === undefined && node.label === 'Pathogen'
          ? { ...nvlNode, pinned: false }
          : nvlNode
      }),
    [visibleNodes, selectedNodeId, pinMap, dimHighlightIds, dimOpacity],
  )
  const pinnedPositions = useMemo<Node[]>(
    // Include `pinned: true` so each layer-driven reapply also reaffirms NVL's pin flag.
    () => Array.from(pinMap, ([id, { x, y }]) => ({ id, x, y, pinned: true })),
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
    () =>
      Array.from(visibleRelationships.values(), (rel) =>
        toNvlRelationship(rel, filters, {
          // A relationship belongs to the hovered connection only when both ends do.
          dimmed:
            dimHighlightIds !== null &&
            !(dimHighlightIds.has(rel.from) && dimHighlightIds.has(rel.to)),
          dimOpacity,
        }),
      ),
    [filters, visibleRelationships, dimHighlightIds, dimOpacity],
  )
  const nvlCallbacks = useMemo<ExternalCallbacks>(
    () => ({
      onLayoutComputing: (isComputing) => {
        // The layout has settled: place the pathogen names on the map (once per map).
        if (!isComputing) {
          backdropRef.current?.settle()
        }
      },
      onLayoutDone: () => {
        backdropRef.current?.settle()
        const nvl = nvlRef.current
        if (nvl === null) {
          return
        }

        const nodeIds = nvl.getNodes().map((node) => node.id)
        if (nodeIds.length === 0) {
          return
        }

        // Layout restarts that keep the node set (e.g. re-applying the pathogen pins
        // after a layout switch) also fire `onLayoutDone`. Refitting then would yank
        // the viewport away from the user, so only fit when the set of nodes actually
        // changed (new graph, expansion, removal).
        const signature = [...nodeIds].sort().join('\u0000')
        if (fittedNodeSignatureRef.current === signature) {
          return
        }

        fittedNodeSignatureRef.current = signature
        nvl.fit(nodeIds)
        // The fit changes the viewport; follow the animated transition frame by frame.
        beginZoomTransitionFollow()
      },
      onZoomTransitionDone: () => {
        // Toolbar zoom and fit animate the viewport; the follow loop has tracked the
        // transition — stop it and repaint once from the settled viewport.
        endZoomTransitionFollow()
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
    [beginZoomTransitionFollow, endZoomTransitionFollow],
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
        {/* Map backdrop (grid + pathogen names) behind the graph: always mounted,
            painted imperatively, fixed in world space like a printed map. Names are
            placed once the layout settles. */}
        <GraphBackdrop
          ref={backdropRef}
          landmarks={backdropLandmarks}
          getViewport={getBackdropViewport}
          getNodes={getBackdropNodes}
          relationships={clusterRelationships}
          placementKey={backdropPlacementKey}
          requestRepaint={repaintBackdrop}
        />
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
          focusSummary={focusSummary}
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
