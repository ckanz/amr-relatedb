import { useCallback, useEffect, useReducer, useState } from 'react'
import type { AtlasHubSummary } from '../db/atlasQueries'
import { getDefaultLandingPathogen } from '../db/pathogenQueries'
import type { ViewMode } from '../components/TopNavBar'
import { DEFAULT_ACTIVE_QUERY, executeActiveQuery, type ActiveQuery } from '../queryPresets'
import { DEFAULT_QUERY_FILTERS, type LayoutMode, type QueryFilters } from '../types/amr'
import type { GraphStateApi } from './useGraphState'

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

interface UseQueryRunnerOptions {
  isReady: boolean
  filters: QueryFilters
  graphState: GraphStateApi
}

/**
 * Executes the active query and owns its UI status, view, layout, and hub selection.
 * Effect cleanup ignores stale results; pathway and explicit layout choices pin layout
 * so later query transitions do not silently override the user's chosen arrangement.
 *
 * Until the user picks a query, the first ready render resolves the default landing pathogen
 * and focuses it (instead of the multi-hub preset). `activeQuery` reports
 * `DEFAULT_ACTIVE_QUERY` only while that resolution is pending or when no pathogen exists.
 */
export function useQueryRunner({ isReady, filters, graphState }: UseQueryRunnerOptions) {
  const [chosenQuery, setChosenQuery] = useState<ActiveQuery | null>(null)
  const [queryUi, dispatchQueryUi] = useReducer(queryUiReducer, INITIAL_QUERY_UI)
  const [viewMode, setViewMode] = useState<ViewMode>('canvas')
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('forceDirected')
  const [layoutPinned, setLayoutPinned] = useState(false)
  const { nodes, replace, setSelectedNodeId } = graphState
  const activeQuery = chosenQuery ?? DEFAULT_ACTIVE_QUERY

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
            pathwayFound:
              chosenQuery.type === 'pathway' && 'pathwayFound' in result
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
  }, [chosenQuery, filters, isReady, replace, setSelectedNodeId])

  const handleQueryChange = useCallback(
    (query: ActiveQuery) => {
      if (query.type === 'pathway') {
        setLayoutMode('hierarchical')
        setLayoutPinned(true)
      } else if (query.type === 'browseHub' && !layoutPinned) {
        setLayoutMode('circular')
      } else if (query.type === 'pathogens' && !layoutPinned) {
        setLayoutMode('forceDirected')
      }
      setChosenQuery(query)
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

  const dismissQueryError = useCallback(() => {
    dispatchQueryUi({ type: 'dismissError' })
  }, [])

  const pathwaySummary =
    queryUi.pathwayFound === true && activeQuery.type === 'pathway'
      ? {
          resistanceGenes: Array.from(nodes.values()).filter(
            (node) => node.label === 'ResistanceGene',
          ).length,
          mechanisms: Array.from(nodes.values()).filter((node) => node.label === 'Mechanism')
            .length,
        }
      : null

  return {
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
    pathwaySummary,
  }
}
