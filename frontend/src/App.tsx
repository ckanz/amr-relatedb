import { useCallback, useEffect, useMemo, useRef } from 'react'
import init from '@relate/relate-wasm'
import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url'
import './styles/index.css'
import ExplorerCanvas from './components/ExplorerCanvas'
import ExplorerSidebar from './components/ExplorerSidebar'
import { HydrationErrorOverlay } from './components/HydrationErrorOverlay'
import LoadingOverlay from './components/LoadingOverlay'
import TopNavBar from './components/TopNavBar'
import { relateInspectorLoaders } from './db/inspectorLoaders'
import { expandNodeNeighborhood } from './db/queries'
import { configureRelateInit } from './db/relateClient'
import { useExplorerState, type ExplorerDataSource } from './hooks/useExplorerState'
import { useHydration } from './hooks/useHydration'
import { usePersistentTheme } from './hooks/usePersistentTheme'
import { useQueryRunner } from './hooks/useQueryRunner'
import { getFocusSummary, getProtectedNodeIds } from './queryPresets'

configureRelateInit(async () => {
  await init({ module_or_path: wasmUrl })
})

/** The app's data source: local Relate WASM queries and inspector loaders. */
const EXPLORER_DATA_SOURCE: ExplorerDataSource = {
  fetchNeighborhood: expandNodeNeighborhood,
  loaders: relateInspectorLoaders,
}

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
    handleQueryChange,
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
  const focusSummary = useMemo(() => getFocusSummary(activeQuery), [activeQuery])

  return (
    <div className={`app-shell ndl-theme-${theme}`}>
      <TopNavBar
        disabled={!isReady}
        elapsedMs={queryUi.elapsedMs}
        isQuerying={queryUi.isQuerying}
        queryError={queryUi.error}
        noResults={queryUi.noResults}
        theme={theme}
        onQueryChange={handleQueryChange}
        onThemeChange={changeTheme}
        onDismissQueryError={dismissQueryError}
      />
      <div className="app-workspace">
        <ExplorerSidebar
          filters={explorer.filters}
          disabled={!isReady}
          isQuerying={queryUi.isQuerying}
          activeQuery={activeQuery}
          // The loaded graph, not the drawn one: hiding a layer must not clear the
          // sidebar's focus or comparison.
          graphNodes={explorer.graphState.nodes}
          onQueryChange={handleQueryChange}
        />
        <main className="app-main">
          <ExplorerCanvas
            explorer={explorer}
            isReady={isReady}
            protectedNodeIds={protectedNodeIds}
            theme={theme}
            focusSummary={focusSummary}
          />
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
