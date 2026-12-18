import { useCallback, useMemo, useState } from 'react'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  EXPLORER_QUERY_FILTERS,
  type GraphData,
  type GraphDisplayOptions,
  type LayoutMode,
  type NodeLabel,
  type QueryFilters,
} from '../types/amr'
import type { GraphQueryResult } from '../types/graphQuery'
import type { InspectorLoaders } from '../types/inspector'
import { useGraphState, type GraphStateApi } from './useGraphState'
import { useNodeExpansion, type NodeExpansionApi } from './useNodeExpansion'

/** No-op elapsed reporter used when the host app does not observe expansion timing. */
function noopQueryElapsed(): void {
  /* Elapsed timing is optional for data sources that do not report it. */
}

/** Inputs to the pure layout rule shared by the app and the MCP widget. */
export interface NextLayoutInput {
  /** Layout currently rendered by the canvas. */
  current: LayoutMode
  /** Whether the user picked a layout explicitly; a pick sticks across later results. */
  userPinned: boolean
  /** Layout suggested for the incoming result, or `null`/`undefined` when none applies. */
  suggested?: LayoutMode | null
}

/**
 * Pure layout rule for incoming query results: a user-picked layout always sticks;
 * otherwise the suggested default for the result applies, and without a suggestion
 * the current layout is kept. There are no query-type special cases here — callers
 * translate their query kinds into a `suggested` layout.
 */
export function nextLayout({ current, userPinned, suggested }: NextLayoutInput): LayoutMode {
  if (userPinned) {
    return current
  }
  return suggested ?? current
}

/** Layout decisions the query runner delegates to the shared explorer shell. */
export interface ExplorerLayoutController {
  /** Layout currently rendered by the canvas. */
  readonly mode: LayoutMode
  /** Applies the shared layout rule for a suggested layout without pinning. */
  readonly applySuggested: (suggested?: LayoutMode | null) => void
  /** Records an explicit user layout pick, which then sticks across later results. */
  readonly pin: (next: LayoutMode) => void
}

/**
 * Layout state driven by the shared `nextLayout` rule: suggestions apply until the
 * user picks a layout, after which the pick sticks.
 */
export function useLayoutController(
  initial: LayoutMode = 'forceDirected',
): ExplorerLayoutController {
  const [layout, setLayout] = useState<{ mode: LayoutMode; pinned: boolean }>({
    mode: initial,
    pinned: false,
  })

  const applySuggested = useCallback((suggested?: LayoutMode | null) => {
    setLayout((previous) => ({
      mode: nextLayout({ current: previous.mode, userPinned: previous.pinned, suggested }),
      pinned: previous.pinned,
    }))
  }, [])

  const pin = useCallback((next: LayoutMode) => {
    setLayout({ mode: next, pinned: true })
  }, [])

  return useMemo(() => ({ mode: layout.mode, applySuggested, pin }), [applySuggested, layout.mode, pin])
}

/**
 * Data-source adapter decoupling the shell from where graph data comes from: the
 * app supplies Relate WASM operations, the MCP widget supplies host tool calls.
 */
export interface ExplorerDataSource {
  /** Fetches a node neighborhood for on-demand expansion (same signature as `useNodeExpansion` expects). */
  readonly fetchNeighborhood: (
    nodeId: string,
    label: NodeLabel,
    filters: QueryFilters,
    limit: number,
  ) => Promise<GraphQueryResult>
  /** Data-source-specific inspector loaders backing the inspector drawer. */
  readonly loaders: InspectorLoaders
}

/** A new graph result applied to the shell, with optional per-result hints. */
export interface ExplorerResultInput {
  /** Graph data replacing the canvas contents. */
  graph: GraphData
  /** Layout suggested for this result; applied through the shared rule unless pinned. */
  suggestedLayout?: LayoutMode | null
  /** Partial display-options override merged on top of the current options. */
  displayOptionsHint?: Partial<GraphDisplayOptions>
  /** Node IDs exempt from automatic clean-up for this result; layer toggles still hide them. */
  protectedNodeIds?: ReadonlySet<string> | ReadonlyArray<string>
}

/** Options for `useExplorerState`. */
export interface UseExplorerStateOptions {
  /** Data-source adapter supplying neighborhood expansion and inspector loaders. */
  dataSource: ExplorerDataSource
  /** Called with the elapsed time of a completed expansion (e.g. for the top-bar timer). */
  onQueryElapsed?: (elapsedMs: number) => void
}

/** State and rules of the shared explorer shell, consumed by `ExplorerCanvas`. */
export interface ExplorerStateApi {
  /** Filters the explorer always uses (every relationship, no practical node cap). */
  filters: QueryFilters
  /** Graph state store holding nodes, relationships, and selection. */
  graphState: GraphStateApi
  /** Node expansion API for loading neighborhoods on demand. */
  expansion: NodeExpansionApi
  /** Inspector loaders taken from the data-source adapter. */
  loaders: InspectorLoaders
  /** Canvas display options; kept across results unless a result provides a hint. */
  displayOptions: GraphDisplayOptions
  /** Replaces the display options (the canvas layer toggles call this). */
  setDisplayOptions: (options: GraphDisplayOptions) => void
  /** Layout currently rendered by the canvas. */
  layoutMode: LayoutMode
  /** Layout decisions delegated to a query runner (`useQueryRunner`). */
  layoutController: ExplorerLayoutController
  /** Applies the shared layout rule for a suggested layout without pinning it. */
  applySuggestedLayout: (suggested?: LayoutMode | null) => void
  /** Records an explicit user layout pick via the canvas layout controls. */
  handleLayoutChange: (next: LayoutMode) => void
  /** Protected node IDs applied through `applyResult` (empty until one arrives). */
  protectedNodeIds: ReadonlySet<string>
  /** Applies a new graph result: invalidates in-flight expansions, replaces the graph, and merges hints. */
  applyResult: (result: ExplorerResultInput) => void
}

/**
 * Shared explorer shell owning the graph workspace state and rules extracted from the
 * app's Canvas tab: the fixed explorer filters, graph state, node expansion, display
 * options (persisted across results, overridden only by an explicit hint), layout state
 * driven by the shared `nextLayout` rule, and protected node IDs. The MCP widget mounts
 * the same shell in a later story; only its data source and theme source differ.
 */
export function useExplorerState({
  dataSource,
  onQueryElapsed,
}: UseExplorerStateOptions): ExplorerStateApi {
  const filters = EXPLORER_QUERY_FILTERS
  const graphState = useGraphState()
  const { replace } = graphState
  const [displayOptions, setDisplayOptions] = useState<GraphDisplayOptions>(() => ({
    ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
  }))
  const layoutController = useLayoutController()
  const { applySuggested: applySuggestedLayout, pin: handleLayoutChange } = layoutController
  const [appliedProtectedNodeIds, setAppliedProtectedNodeIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const expansion = useNodeExpansion(
    graphState,
    filters,
    onQueryElapsed ?? noopQueryElapsed,
    dataSource.fetchNeighborhood,
  )
  const { invalidate } = expansion

  const applyResult = useCallback(
    ({
      graph,
      suggestedLayout,
      displayOptionsHint,
      protectedNodeIds,
    }: ExplorerResultInput) => {
      // A fresh result invalidates in-flight expansions, as canvas clears and host
      // graph replacements do; late merges must never land in the newer graph.
      invalidate()
      replace(graph)
      if (suggestedLayout !== undefined) {
        applySuggestedLayout(suggestedLayout)
      }
      // Display options persist across results; only an explicit hint overrides them.
      if (displayOptionsHint !== undefined) {
        setDisplayOptions((current) => ({ ...current, ...displayOptionsHint }))
      }
      if (protectedNodeIds !== undefined) {
        setAppliedProtectedNodeIds(new Set(protectedNodeIds))
      }
    },
    [applySuggestedLayout, invalidate, replace],
  )

  return {
    filters,
    graphState,
    expansion,
    loaders: dataSource.loaders,
    displayOptions,
    setDisplayOptions,
    layoutMode: layoutController.mode,
    layoutController,
    applySuggestedLayout,
    handleLayoutChange,
    protectedNodeIds: appliedProtectedNodeIds,
    applyResult,
  }
}
