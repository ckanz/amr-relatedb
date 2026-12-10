import { useMemo, useState } from 'react'
import init from '@relate/relate-wasm'
import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url'
import './styles/index.css'
import AtlasView from './components/AtlasView'
import ExplorerSidebar from './components/ExplorerSidebar'
import GraphWorkspace from './components/GraphWorkspace'
import { HydrationErrorOverlay } from './components/HydrationErrorOverlay'
import LoadingOverlay from './components/LoadingOverlay'
import TopNavBar from './components/TopNavBar'
import { WorkspaceHeading } from './components/WorkspaceHeading'
import { relateInspectorLoaders } from './db/inspectorLoaders'
import { expandNodeNeighborhood } from './db/queries'
import { configureRelateInit } from './db/relateClient'
import { useGraphState } from './hooks/useGraphState'
import { useHydration } from './hooks/useHydration'
import { useNodeExpansion } from './hooks/useNodeExpansion'
import { usePersistentTheme } from './hooks/usePersistentTheme'
import { useQueryRunner } from './hooks/useQueryRunner'
import { useVisibleGraph } from './hooks/useVisibleGraph'
import { getProtectedNodeIds } from './queryPresets'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  EXPLORER_QUERY_FILTERS,
  type QueryFilters,
} from './types/amr'

configureRelateInit(async () => {
  await init({ module_or_path: wasmUrl })
})

// Atlas remains implemented for a future view, but Canvas is the only exposed view for now.
const SHOW_VIEW_SWITCHER = false

function App() {
  const filters: QueryFilters = EXPLORER_QUERY_FILTERS
  const [displayOptions, setDisplayOptions] = useState(DEFAULT_GRAPH_DISPLAY_OPTIONS)
  const { status, progress, error: hydrationError, startHydration } = useHydration()
  const { theme, changeTheme } = usePersistentTheme()
  const graphState = useGraphState()
  const isReady = status === 'ready'
  const {
    activeQuery,
    queryUi,
    viewMode,
    setViewMode,
    layoutMode,
    handleQueryChange,
    handleLayoutChange,
    handleSelectHub,
    recordQueryElapsed,
    dismissQueryError,
  } = useQueryRunner({ isReady, filters, graphState })
  const protectedNodeIds = useMemo(() => getProtectedNodeIds(activeQuery), [activeQuery])
  const visibleGraph = useVisibleGraph(
    graphState.nodes,
    graphState.relationships,
    filters,
    displayOptions,
    protectedNodeIds,
  )
  const expansion = useNodeExpansion(
    graphState,
    filters,
    recordQueryElapsed,
    expandNodeNeighborhood,
  )

  return (
    <div className={`app-shell ndl-theme-${theme}`}>
      <TopNavBar
        disabled={!isReady}
        elapsedMs={queryUi.elapsedMs}
        isQuerying={queryUi.isQuerying}
        queryError={queryUi.error}
        noResults={queryUi.noResults}
        theme={theme}
        viewMode={viewMode}
        onQueryChange={handleQueryChange}
        onThemeChange={changeTheme}
        onViewModeChange={setViewMode}
        onDismissQueryError={dismissQueryError}
        showViewSwitcher={SHOW_VIEW_SWITCHER}
      />
      <div className="app-workspace">
        <ExplorerSidebar
          filters={filters}
          disabled={!isReady}
          isQuerying={queryUi.isQuerying}
          activeQuery={activeQuery}
          graphNodes={visibleGraph.nodes}
          onQueryChange={handleQueryChange}
        />
        <main className="app-main">
          <WorkspaceHeading
            activeQuery={activeQuery}
            viewMode={viewMode}
            nodeCount={graphState.nodes.size}
            relationshipCount={graphState.relationships.size}
            visibleNodeCount={visibleGraph.nodes.size}
            visibleRelationshipCount={visibleGraph.relationships.size}
          />
          {viewMode === 'atlas' ? (
            <AtlasView filters={filters} isReady={isReady} onSelectHub={handleSelectHub} />
          ) : (
            <GraphWorkspace
              filters={filters}
              isReady={isReady}
              graphState={graphState}
              expansion={expansion}
              loaders={relateInspectorLoaders}
              layout={layoutMode}
              onLayoutChange={handleLayoutChange}
              displayOptions={displayOptions}
              onDisplayOptionsChange={setDisplayOptions}
              protectedNodeIds={protectedNodeIds}
            />
          )}
        </main>
      </div>
      {status === 'loading' && <LoadingOverlay stage={progress.stage} pct={progress.pct} />}
      {status === 'error' && hydrationError !== null && (
        <HydrationErrorOverlay error={hydrationError} onRetry={startHydration} />
      )}
    </div>
  )
}

export default App
