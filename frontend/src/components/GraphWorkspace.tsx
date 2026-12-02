import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import type { GraphDisplayOptions, LayoutMode, QueryFilters } from '../types/amr'
import type { InspectorLoaders } from '../types/inspector'
import GraphCanvas from './GraphCanvas'
import InspectorDrawer from './InspectorDrawer'

export interface GraphWorkspaceProps {
  filters: QueryFilters
  isReady: boolean
  graphState: GraphStateApi
  expansion: NodeExpansionApi
  /** Data-source-specific inspector loaders (local Relate DB or MCP host snapshots). */
  loaders: InspectorLoaders
  layout: LayoutMode
  onLayoutChange: (layout: LayoutMode) => void
  displayOptions: GraphDisplayOptions
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
  emptyStateDescription?: string
  /** Landmark element; use `main` when the workspace is the page's primary content. */
  as?: 'main' | 'section'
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
  emptyStateDescription,
  as: Container = 'section',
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
        emptyStateDescription={emptyStateDescription}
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
