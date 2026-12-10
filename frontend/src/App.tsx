import { useCallback, useEffect, useMemo, useRef } from 'react'
import init from '@relate/relate-wasm'
import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url'
import './styles/index.css'
import AtlasView from './components/AtlasView'
import ExplorerCanvas from './components/ExplorerCanvas'
import ExplorerSidebar from './components/ExplorerSidebar'
import { HydrationErrorOverlay } from './components/HydrationErrorOverlay'
import LoadingOverlay from './components/LoadingOverlay'
import TopNavBar from './components/TopNavBar'
import { WorkspaceHeading } from './components/WorkspaceHeading'
import { relateInspectorLoaders } from './db/inspectorLoaders'
import { expandNodeNeighborhood } from './db/queries'
import { configureRelateInit } from './db/relateClient'
import { useExplorerState, type ExplorerDataSource } from './hooks/useExplorerState'
import { useHydration } from './hooks/useHydration'
import { usePersistentTheme } from './hooks/usePersistentTheme'
import { useQueryRunner } from './hooks/useQueryRunner'
import { useVisibleGraph } from './hooks/useVisibleGraph'
import { getProtectedNodeIds } from './queryPresets'

configureRelateInit(async () => {
  await init({ module_or_path: wasmUrl })
})

/** The app's data source: local Relate WASM queries and inspector loaders. */
const EXPLORER_DATA_SOURCE: ExplorerDataSource = {
  fetchNeighborhood: expandNodeNeighborhood,
  loaders: relateInspectorLoaders,
}

// Atlas remains implemented for a future view, but Canvas is the only exposed view for now.
const SHOW_VIEW_SWITCHER = false

function App() {
  const { status, progress, error: hydrationError, startHydration } = useHydration()
  const { theme, changeTheme } = usePersistentTheme()
  const isReady = status === 'ready'
  // The shell owns node expansion, but the query runner owns the elapsed-time UI;
  // this indirection forwards expansion timing once the runner exists.
  const queryElapsedRef = useRef<(elapsedMs: number) => void>(() => undefined)
  const handleQueryElapsed = useCallback((elapsedMs: number) => {
    queryElapsedRef.current(elapsedMs)
  }, [])
  const explorer = useExplorerState({
    dataSource: EXPLORER_DATA_SOURCE,
    onQueryElapsed: handleQueryElapsed,
  })
  const {
    activeQuery,
    queryUi,
    viewMode,
    setViewMode,
    handleQueryChange,
    handleSelectHub,
    recordQueryElapsed,
    dismissQueryError,
  } = useQueryRunner({
    isReady,
    filters: explorer.filters,
    graphState: explorer.graphState,
    layout: explorer.layoutController,
  })
  useEffect(() => {
    queryElapsedRef.current = recordQueryElapsed
  }, [recordQueryElapsed])
  const protectedNodeIds = useMemo(() => getProtectedNodeIds(activeQuery), [activeQuery])
  const visibleGraph = useVisibleGraph(
    explorer.graphState.nodes,
    explorer.graphState.relationships,
    explorer.filters,
    explorer.displayOptions,
    protectedNodeIds,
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
          filters={explorer.filters}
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
            nodeCount={explorer.graphState.nodes.size}
            relationshipCount={explorer.graphState.relationships.size}
            visibleNodeCount={visibleGraph.nodes.size}
            visibleRelationshipCount={visibleGraph.relationships.size}
          />
          {viewMode === 'atlas' ? (
            <AtlasView filters={explorer.filters} isReady={isReady} onSelectHub={handleSelectHub} />
          ) : (
            <ExplorerCanvas
              explorer={explorer}
              isReady={isReady}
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
