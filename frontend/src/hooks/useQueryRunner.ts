import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import type { AtlasHubSummary } from '../db/atlasQueries'
import { getDefaultLandingPathogen } from '../db/pathogenQueries'
import type { ViewMode } from '../components/TopNavBar'
import { DEFAULT_ACTIVE_QUERY, executeActiveQuery, type ActiveQuery } from '../queryPresets'
import { DEFAULT_QUERY_FILTERS, type LayoutMode, type QueryFilters } from '../types/amr'
import { nextLayout, type ExplorerLayoutController } from './useExplorerState'
import type { GraphStateApi } from './useGraphState'

interface QueryUiState {
  elapsedMs: number | null
  isQuerying: boolean
  error: string | null
  noResults: boolean
}

type QueryUiAction =
  | { type: 'start' }
  | { type: 'success'; elapsedMs: number; noResults: boolean }
  | { type: 'failure'; message: string }
  | { type: 'dismissError' }
  | { type: 'recordElapsed'; elapsedMs: number }

const INITIAL_QUERY_UI: QueryUiState = {
  elapsedMs: null,
  isQuerying: false,
  error: null,
  noResults: false,
}

function queryUiReducer(state: QueryUiState, action: QueryUiAction): QueryUiState {
  switch (action.type) {
    case 'start':
      return { ...state, isQuerying: true, error: null, noResults: false }
    case 'success':
      return {
        elapsedMs: action.elapsedMs,
        isQuerying: false,
        error: null,
        noResults: action.noResults,
      }
    case 'failure':
      return { ...state, isQuerying: false, error: action.message, noResults: false }
    case 'dismissError':
      return { ...state, error: null }
    case 'recordElapsed':
      return { ...state, elapsedMs: action.elapsedMs }
  }
}

interface UseQueryRunnerOptions {
  isReady: boolean
  filters: QueryFilters
  graphState: GraphStateApi
  /**
   * Layout decisions delegated to the shared explorer shell (`useExplorerState`).
   * When omitted, a local controller implementing the same shared `nextLayout` rule
   * is used (tests and callers without the shell).
   */
  layout?: ExplorerLayoutController
}

/**
 * Layout suggested for a query kind, applied through the shared rule unless the user
 * pinned a layout. Hub browses render circular; pathogen views render force-directed.
 */
export function suggestedLayoutForQuery(query: ActiveQuery): LayoutMode | null {
  if (query.type === 'browseHub') {
    return 'circular'
  }
  if (query.type === 'pathogens') {
    return 'forceDirected'
  }
  return null
}

/**
 * Executes the active query and owns its UI status, view, and hub selection. Layout is
 * delegated to the shared explorer rule: until the user pins a layout, each query applies
 * its suggested default (`suggestedLayoutForQuery`).
 *
 * Until the user picks a query, the first ready render resolves the default landing pathogen
 * and focuses it (instead of the multi-hub preset). `activeQuery` is `null` while that
 * resolution is pending, and `DEFAULT_ACTIVE_QUERY` when no pathogen can be resolved.
 */
export function useQueryRunner({ isReady, filters, graphState, layout }: UseQueryRunnerOptions) {
  const [chosenQuery, setChosenQuery] = useState<ActiveQuery | null>(null)
  const [queryUi, dispatchQueryUi] = useReducer(queryUiReducer, INITIAL_QUERY_UI)
  const [viewMode, setViewMode] = useState<ViewMode>('canvas')
  const [fallbackLayout, setFallbackLayout] = useState<{ mode: LayoutMode; pinned: boolean }>({
    mode: 'forceDirected',
    pinned: false,
  })
  const fallbackApplySuggested = useCallback((suggested?: LayoutMode | null) => {
    setFallbackLayout((previous) => ({
      mode: nextLayout({ current: previous.mode, userPinned: previous.pinned, suggested }),
      pinned: previous.pinned,
    }))
  }, [])
  const fallbackPin = useCallback((next: LayoutMode) => {
    setFallbackLayout({ mode: next, pinned: true })
  }, [])
  const layoutControl = useMemo(
    () =>
      layout ?? {
        mode: fallbackLayout.mode,
        applySuggested: fallbackApplySuggested,
        pin: fallbackPin,
      },
    [fallbackApplySuggested, fallbackPin, fallbackLayout.mode, layout],
  )
  const { replace, setSelectedNodeId } = graphState
  const activeQuery = chosenQuery

  useEffect(() => {
    if (!isReady || chosenQuery !== null) {
      return
    }

    let active = true
    dispatchQueryUi({ type: 'start' })

    void getDefaultLandingPathogen(DEFAULT_QUERY_FILTERS)
      .then((landing) => {
        if (active) {
          setChosenQuery(
            landing === null
              ? DEFAULT_ACTIVE_QUERY
              : { type: 'pathogens', pathogenIds: [landing.id], pathogenNames: [landing.name] },
          )
        }
      })
      .catch(() => {
        // Fall back to the curated preset; it reports its own failure if the database is unusable.
        if (active) {
          setChosenQuery(DEFAULT_ACTIVE_QUERY)
        }
      })

    return () => {
      active = false
    }
  }, [chosenQuery, isReady])

  useEffect(() => {
    if (!isReady || chosenQuery === null) {
      return
    }

    let active = true
    dispatchQueryUi({ type: 'start' })

    void executeActiveQuery(chosenQuery, filters)
      .then((result) => {
        if (active) {
          replace(result.data)
          const hubNodeId =
            chosenQuery.type === 'hub'
              ? chosenQuery.hubId
              : chosenQuery.type === 'browseHub'
                ? chosenQuery.nodeId
                : null
          if (hubNodeId !== null && result.data.nodes.some((node) => node.id === hubNodeId)) {
            setSelectedNodeId(hubNodeId)
          }
          dispatchQueryUi({
            type: 'success',
            elapsedMs: result.elapsedMs,
            noResults: result.data.nodes.length === 0,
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
  }, [chosenQuery, filters, isReady, replace, setSelectedNodeId])

  const handleQueryChange = useCallback(
    (query: ActiveQuery) => {
      layoutControl.applySuggested(suggestedLayoutForQuery(query))
      setChosenQuery(query)
      setViewMode('canvas')
    },
    [layoutControl],
  )

  const handleLayoutChange = useCallback(
    (nextLayout: LayoutMode) => {
      layoutControl.pin(nextLayout)
    },
    [layoutControl],
  )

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

  const dismissQueryError = useCallback(() => {
    dispatchQueryUi({ type: 'dismissError' })
  }, [])

  return {
    activeQuery,
    queryUi,
    viewMode,
    setViewMode,
    layoutMode: layoutControl.mode,
    handleQueryChange,
    handleLayoutChange,
    handleSelectHub,
    recordQueryElapsed,
    dismissQueryError,
  }
}
