import { useCallback, useEffect, useReducer, useState } from 'react'
import type { AtlasHubSummary } from '../db/atlasQueries'
import type { ViewMode } from '../components/TopNavBar'
import {
  DEFAULT_ACTIVE_QUERY,
  executeActiveQuery,
  type ActiveQuery,
} from '../queryPresets'
import type { LayoutMode, QueryFilters } from '../types/amr'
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
 */
export function useQueryRunner({ isReady, filters, graphState }: UseQueryRunnerOptions) {
  const [activeQuery, setActiveQuery] = useState<ActiveQuery>(DEFAULT_ACTIVE_QUERY)
  const [queryUi, dispatchQueryUi] = useReducer(queryUiReducer, INITIAL_QUERY_UI)
  const [viewMode, setViewMode] = useState<ViewMode>('canvas')
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('forceDirected')
  const [layoutPinned, setLayoutPinned] = useState(false)
  const { nodes, replace, setSelectedNodeId } = graphState

  useEffect(() => {
    if (!isReady) {
      return
    }

    let active = true
    dispatchQueryUi({ type: 'start' })

    void executeActiveQuery(activeQuery, filters)
      .then((result) => {
        if (active) {
          replace(result.data)
          const hubNodeId =
            activeQuery.type === 'hub'
              ? activeQuery.hubId
              : activeQuery.type === 'browseHub'
                ? activeQuery.nodeId
                : null
          if (hubNodeId !== null && result.data.nodes.some((node) => node.id === hubNodeId)) {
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
  }, [activeQuery, filters, isReady, replace, setSelectedNodeId])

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
