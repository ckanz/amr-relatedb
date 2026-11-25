import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Banner, FilledButton, Flex, ReadOnlyTag, Typography } from '@neo4j-ndl/react'
import init from '@relate/relate-wasm'
import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url'
import './App.css'
import AtlasView from './components/AtlasView'
import ExplorerSidebar from './components/ExplorerSidebar'
import GraphCanvas from './components/GraphCanvas'
import InspectorDrawer from './components/InspectorDrawer'
import LoadingOverlay from './components/LoadingOverlay'
import TopNavBar, { type AppTheme, type ViewMode } from './components/TopNavBar'
import type { AtlasHubSummary } from './db/atlasQueries'
import { relateInspectorLoaders } from './db/inspectorLoaders'
import { expandNodeNeighborhood } from './db/queries'
import { hydrateDatabase, loadSeed } from './db/seedLoader'
import { configureRelateInit, onEngineReset } from './db/relateClient'
import {
  beginHydration,
  completeHydration,
  markSeedFetchEnd,
  markSeedFetchStart,
} from './hydrationTiming'
import { useGraphState } from './hooks/useGraphState'
import { useNodeExpansion } from './hooks/useNodeExpansion'
import {
  DEFAULT_ACTIVE_QUERY,
  executeActiveQuery,
  getActiveViewTitle,
  type ActiveQuery,
} from './queryPresets'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  DEFAULT_QUERY_FILTERS,
  type AmrSeed,
  type LayoutMode,
  type QueryFilters,
} from './types/amr'

configureRelateInit(async () => {
  await init({ module_or_path: wasmUrl })
})

type HydrationStatus = 'loading' | 'ready' | 'error'

interface HydrationProgress {
  stage: string
  pct: number
}

interface QueryUiState {
  elapsedMs: number | null
  isQuerying: boolean
  error: string | null
  noResults: boolean
  pathwayFound: boolean | null
}

type QueryUiAction =
  | { type: 'start' }
  | { type: 'success'; elapsedMs: number; noResults: boolean; pathwayFound: boolean | null }
  | { type: 'failure'; message: string }
  | { type: 'dismissError' }
  | { type: 'recordElapsed'; elapsedMs: number }

const INITIAL_QUERY_UI: QueryUiState = {
  elapsedMs: null,
  isQuerying: false,
  error: null,
  noResults: false,
  pathwayFound: null,
}

function queryUiReducer(state: QueryUiState, action: QueryUiAction): QueryUiState {
  switch (action.type) {
    case 'start':
      return { ...state, isQuerying: true, error: null, noResults: false, pathwayFound: null }
    case 'success':
      return {
        elapsedMs: action.elapsedMs,
        isQuerying: false,
        error: null,
        noResults: action.noResults,
        pathwayFound: action.pathwayFound,
      }
    case 'failure':
      return { ...state, isQuerying: false, error: action.message, noResults: false }
    case 'dismissError':
      return { ...state, error: null }
    case 'recordElapsed':
      return { ...state, elapsedMs: action.elapsedMs }
  }
}

const INITIAL_PROGRESS: HydrationProgress = {
  stage: 'Loading CARD data…',
  pct: 0,
}

function getStoredTheme(): AppTheme {
  try {
    return window.localStorage.getItem('amr-theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function App() {
  const [status, setStatus] = useState<HydrationStatus>('loading')
  const [progress, setProgress] = useState<HydrationProgress>(INITIAL_PROGRESS)
  const [error, setError] = useState<Error | null>(null)
  const [filters, setFilters] = useState<QueryFilters>(DEFAULT_QUERY_FILTERS)
  const [activeQuery, setActiveQuery] = useState<ActiveQuery>(DEFAULT_ACTIVE_QUERY)
  const [queryUi, dispatchQueryUi] = useReducer(queryUiReducer, INITIAL_QUERY_UI)
  const [theme, setTheme] = useState<AppTheme>(getStoredTheme)
  const [viewMode, setViewMode] = useState<ViewMode>('canvas')
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('forceDirected')
  const [layoutPinned, setLayoutPinned] = useState(false)
  const [displayOptions, setDisplayOptions] = useState(DEFAULT_GRAPH_DISPLAY_OPTIONS)
  const graphState = useGraphState()

  const mountedRef = useRef(false)
  const seedPromiseRef = useRef<Promise<AmrSeed> | null>(null)
  const hydrationPromiseRef = useRef<Promise<void> | null>(null)
  const activeHydrationRef = useRef<object | null>(null)

  const getSeed = useCallback(() => {
    if (seedPromiseRef.current === null) {
      const seedPromise = (async () => {
        markSeedFetchStart()
        const seed = await loadSeed()
        markSeedFetchEnd()
        return seed
      })()
      seedPromiseRef.current = seedPromise
      void seedPromise.catch(() => {
        seedPromiseRef.current = null
      })
    }

    return seedPromiseRef.current
  }, [])

  const startHydration = useCallback(() => {
    if (hydrationPromiseRef.current !== null) {
      return
    }

    setStatus('loading')
    setProgress(INITIAL_PROGRESS)
    setError(null)

    const activeHydration: object = {}
    activeHydrationRef.current = activeHydration

    const operation = (async () => {
      const seed = await getSeed()
      beginHydration()
      await hydrateDatabase(seed, (stage, pct) => {
        if (mountedRef.current && activeHydrationRef.current === activeHydration) {
          setProgress({ stage, pct })
        }
      })
    })()

    hydrationPromiseRef.current = operation

    void operation
      .then(() => {
        if (mountedRef.current && activeHydrationRef.current === activeHydration) {
          completeHydration()
          setError(null)
          setStatus('ready')
        }
      })
      .catch((hydrationError: unknown) => {
        if (mountedRef.current && activeHydrationRef.current === activeHydration) {
          setError(
            hydrationError instanceof Error ? hydrationError : new Error(String(hydrationError)),
          )
          setStatus('error')
        }
      })
      .finally(() => {
        if (hydrationPromiseRef.current === operation) {
          hydrationPromiseRef.current = null
        }
      })
  }, [getSeed])

  const handleEngineReset = useCallback(() => {
    hydrationPromiseRef.current = null
    activeHydrationRef.current = null
    startHydration()
  }, [startHydration])

  useEffect(() => {
    mountedRef.current = true
    const unsubscribe = onEngineReset(handleEngineReset)
    startHydration()

    return () => {
      mountedRef.current = false
      unsubscribe()
    }
  }, [handleEngineReset, startHydration])

  const replaceGraph = graphState.replace
  const setSelectedNodeId = graphState.setSelectedNodeId

  useEffect(() => {
    if (status !== 'ready') {
      return
    }

    let active = true
    dispatchQueryUi({ type: 'start' })

    void executeActiveQuery(activeQuery, filters)
      .then((result) => {
        if (active) {
          replaceGraph(result.data)
          const hubNodeId =
            activeQuery.type === 'hub'
              ? activeQuery.hubId
              : activeQuery.type === 'browseHub'
                ? activeQuery.nodeId
                : null
          if (
            hubNodeId !== null &&
            result.data.nodes.some((node) => node.id === hubNodeId)
          ) {
            setSelectedNodeId(hubNodeId)
          }
          dispatchQueryUi({
            type: 'success',
            elapsedMs: result.elapsedMs,
            noResults: result.data.nodes.length === 0,
            pathwayFound:
              activeQuery.type === 'pathway' && 'pathwayFound' in result
                ? result.pathwayFound
                : null,
          })
        }
      })
      .catch((queryFailure: unknown) => {
        if (active) {
          dispatchQueryUi({
            type: 'failure',
            message: queryFailure instanceof Error ? queryFailure.message : String(queryFailure),
          })
        }
      })

    return () => {
      active = false
    }
  }, [activeQuery, filters, replaceGraph, setSelectedNodeId, status])

  const handleThemeChange = useCallback((nextTheme: AppTheme) => {
    setTheme(nextTheme)
    try {
      window.localStorage.setItem('amr-theme', nextTheme)
    } catch {
      return
    }
  }, [])

  const handleQueryChange = useCallback(
    (query: ActiveQuery) => {
      if (query.type === 'pathway') {
        setLayoutMode('hierarchical')
        setLayoutPinned(true)
      } else if (query.type === 'browseHub' && !layoutPinned) {
        setLayoutMode('circular')
      }
      setActiveQuery(query)
      setViewMode('canvas')
    },
    [layoutPinned],
  )

  const handleLayoutChange = useCallback((nextLayout: LayoutMode) => {
    setLayoutMode(nextLayout)
    setLayoutPinned(true)
  }, [])

  const handleSelectHub = useCallback(
    (summary: AtlasHubSummary) => {
      handleQueryChange({
        type: 'hub',
        hubId: summary.id,
        hubName: summary.name,
        dimension: summary.label,
      })
    },
    [handleQueryChange],
  )

  const recordQueryElapsed = useCallback((queryElapsedMs: number) => {
    dispatchQueryUi({ type: 'recordElapsed', elapsedMs: queryElapsedMs })
  }, [])
  const expansion = useNodeExpansion(
    graphState,
    filters,
    recordQueryElapsed,
    expandNodeNeighborhood,
  )
  const pathwaySummary =
    queryUi.pathwayFound === true && activeQuery.type === 'pathway'
      ? {
          resistanceGenes: Array.from(graphState.nodes.values()).filter(
            (node) => node.label === 'ResistanceGene',
          ).length,
          mechanisms: Array.from(graphState.nodes.values()).filter(
            (node) => node.label === 'Mechanism',
          ).length,
        }
      : null

  return (
    <div className={`app-shell ndl-theme-${theme}`}>
      <TopNavBar
        disabled={status !== 'ready'}
        elapsedMs={queryUi.elapsedMs}
        isQuerying={queryUi.isQuerying}
        queryError={queryUi.error}
        noResults={queryUi.noResults}
        theme={theme}
        viewMode={viewMode}
        onQueryChange={handleQueryChange}
        onThemeChange={handleThemeChange}
        onViewModeChange={setViewMode}
        onDismissQueryError={() => dispatchQueryUi({ type: 'dismissError' })}
      />
      <div className="app-workspace">
        <ExplorerSidebar
          filters={filters}
          disabled={status !== 'ready'}
          activeQuery={activeQuery}
          displayOptions={displayOptions}
          pathwayFound={queryUi.pathwayFound}
          pathwaySummary={pathwaySummary}
          onQueryChange={handleQueryChange}
          onFiltersChange={setFilters}
          onDisplayOptionsChange={setDisplayOptions}
        />
        <main className="app-main">
          <Flex
            flexDirection="row"
            alignItems="center"
            justifyContent="space-between"
            flexWrap="wrap"
            gap="16"
            className="workspace-heading"
          >
            <Flex gap="4">
              <Typography variant="label" className="workspace-eyebrow">
                CURRENT VIEW
              </Typography>
              <Typography as="h2" variant="title-3">
                {viewMode === 'atlas' ? 'Atlas' : getActiveViewTitle(activeQuery)}
              </Typography>
              <Typography variant="body-small" className="workspace-description">
                {viewMode === 'atlas'
                  ? 'Browse and compare resistance hubs across the CARD knowledge graph.'
                  : 'Select a node to inspect it. Double-click to reveal its neighborhood.'}
              </Typography>
            </Flex>
            {viewMode === 'canvas' && (
              <Flex flexDirection="row" alignItems="center" gap="8" className="workspace-summary">
                <ReadOnlyTag size="small">{graphState.nodes.size} nodes</ReadOnlyTag>
                <ReadOnlyTag size="small">{graphState.relationships.size} relationships</ReadOnlyTag>
              </Flex>
            )}
          </Flex>
          {viewMode === 'atlas' ? (
            <AtlasView
              filters={filters}
              isReady={status === 'ready'}
              onSelectHub={handleSelectHub}
            />
          ) : (
            <section className="app-canvas-region">
              <GraphCanvas
                filters={filters}
                isReady={status === 'ready'}
                graphState={graphState}
                expansion={expansion}
                layout={layoutMode}
                onLayoutChange={handleLayoutChange}
                displayOptions={displayOptions}
              />
              <InspectorDrawer
                filters={filters}
                graphState={graphState}
                expansion={expansion}
                loaders={relateInspectorLoaders}
              />
            </section>
          )}
        </main>
      </div>
      {status === 'loading' && <LoadingOverlay stage={progress.stage} pct={progress.pct} />}
      {status === 'error' && error !== null && (
        <div className="hydration-error-overlay" role="alert">
          <div className="hydration-error-panel">
            <Banner variant="danger" isAlert hasIcon>
              <Banner.Header>Unable to prepare the graph</Banner.Header>
              <Banner.Description>{error.message}</Banner.Description>
            </Banner>
            <FilledButton onClick={() => startHydration()}>Retry database setup</FilledButton>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
