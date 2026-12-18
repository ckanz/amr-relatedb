import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import type { GraphDisplayOptions, LayoutMode, QueryFilters } from '../types/amr'
import type { InspectorLoaders } from '../types/inspector'
import type { AppTheme } from '../theme'
import GraphCanvas from './GraphCanvas'
import InspectorDrawer from './InspectorDrawer'

/** Props for the data-source-agnostic graph workspace shared by the app and MCP widget. */
export interface GraphWorkspaceProps {
  /** Active query filters used for styling, expansion, and inspector queries. */
  filters: QueryFilters
  /** Whether the backing data source is ready (hides the empty/loading state). */
  isReady: boolean
  /** Graph state store holding nodes, relationships, and selection. */
  graphState: GraphStateApi
  /** Node expansion API for loading neighborhoods on demand. */
  expansion: NodeExpansionApi
  /** Data-source-specific inspector loaders (local Relate DB or MCP host snapshots). */
  loaders: InspectorLoaders
  /** Current canvas layout mode. */
  layout: LayoutMode
  /** Called when the user switches layout mode. */
  onLayoutChange: (layout: LayoutMode) => void
  /** Canvas display options (e.g. gene-family grouping). */
  displayOptions: GraphDisplayOptions
  /** Called when display options change (owned by the parent via `useState`). */
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
  /**
   * IDs of the view's subject, exempt from automatic clean-up of nodes left without links
   * (layer toggles still hide them). Memoize the value.
   */
  protectedNodeIds?: ReadonlySet<string> | ReadonlyArray<string>
  /** Optional copy shown when the canvas has no nodes. */
  emptyStateDescription?: string
  /** Landmark element; use `main` when the workspace is the page's primary content. */
  as?: 'main' | 'section'
  /** Active app theme for canvas-native colours. */
  theme: AppTheme
  /** Legend summary of the focused or compared entities; omit when nothing is focused. */
  focusSummary?: string | null
}

/**
 * Shared graph canvas + inspector composition rendered by both the standalone app and
 * the MCP widget. It is agnostic of where graph data, expansions, and details come from.
 */
export function GraphWorkspace({
  filters,
  isReady,
  graphState,
  expansion,
  loaders,
  layout,
  onLayoutChange,
  displayOptions,
  onDisplayOptionsChange,
  protectedNodeIds,
  emptyStateDescription,
  as: Container = 'section',
  theme,
  focusSummary,
}: GraphWorkspaceProps) {
  return (
    <Container className="app-canvas-region">
      <GraphCanvas
        filters={filters}
        isReady={isReady}
        graphState={graphState}
        expansion={expansion}
        layout={layout}
        onLayoutChange={onLayoutChange}
        displayOptions={displayOptions}
        onDisplayOptionsChange={onDisplayOptionsChange}
        protectedNodeIds={protectedNodeIds}
        emptyStateDescription={emptyStateDescription}
        theme={theme}
        focusSummary={focusSummary}
      />
      <InspectorDrawer
        filters={filters}
        graphState={graphState}
        expansion={expansion}
        loaders={loaders}
      />
    </Container>
  )
}

export default GraphWorkspace
