import type { ExplorerStateApi } from '../hooks/useExplorerState'
import type { AppTheme } from '../theme'
import GraphWorkspace from './GraphWorkspace'

/** Props for the shared explorer canvas backed by the `useExplorerState` shell. */
export interface ExplorerCanvasProps {
  /** Explorer shell state owning filters, graph state, expansion, options, and layout. */
  explorer: ExplorerStateApi
  /** Whether the backing data source is ready (hides the empty/loading state). */
  isReady: boolean
  /**
   * Overrides the shell's protected node IDs when they are derived outside the shell
   * (the app derives them from the active query); defaults to the IDs applied through
   * `explorer.applyResult`.
   */
  protectedNodeIds?: ReadonlySet<string> | ReadonlyArray<string>
  /** Optional copy shown when the canvas has no nodes. */
  emptyStateDescription?: string
  /** Landmark element; use `main` when the workspace is the page's primary content. */
  as?: 'main' | 'section'
  /** Active app theme for canvas-native colours. */
  theme: AppTheme
  /**
   * Legend summary of the focused or compared entities, derived from the app's active
   * query; the MCP widget omits it.
   */
  focusSummary?: string | null
}

/**
 * Renders the shared `GraphWorkspace` from the `useExplorerState` shell. The app's
 * Canvas tab and the MCP widget both mount this composition; only their data-source
 * adapter (and theme source) differ.
 */
export function ExplorerCanvas({
  explorer,
  isReady,
  protectedNodeIds,
  emptyStateDescription,
  as: Container,
  theme,
  focusSummary,
}: ExplorerCanvasProps) {
  return (
    <GraphWorkspace
      filters={explorer.filters}
      isReady={isReady}
      graphState={explorer.graphState}
      expansion={explorer.expansion}
      loaders={explorer.loaders}
      layout={explorer.layoutMode}
      onLayoutChange={explorer.handleLayoutChange}
      displayOptions={explorer.displayOptions}
      onDisplayOptionsChange={explorer.setDisplayOptions}
      protectedNodeIds={protectedNodeIds ?? explorer.protectedNodeIds}
      emptyStateDescription={emptyStateDescription}
      as={Container}
      theme={theme}
      focusSummary={focusSummary}
    />
  )
}

export default ExplorerCanvas
