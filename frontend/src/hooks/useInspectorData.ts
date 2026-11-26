import { useCallback, useEffect, useReducer, useState } from 'react'
import { DEFAULT_BREAKDOWN_LIMIT } from '../components/inspectorHelpers'
import type { NodeLabel, QueryFilters } from '../types/amr'
import type {
  InspectorLoaders,
  NodeDetails,
  PrevalenceBreakdown,
} from '../types/inspector'

interface InspectorDataState {
  nodeId: string | null
  loading: boolean
  details: NodeDetails | null
  breakdown: PrevalenceBreakdown | null
  error: string | null
}

type InspectorDataAction =
  | { type: 'start'; nodeId: string }
  | { type: 'success'; nodeId: string; details: NodeDetails; breakdown: PrevalenceBreakdown | null }
  | { type: 'failure'; nodeId: string; message: string }

const INITIAL_INSPECTOR_DATA: InspectorDataState = {
  nodeId: null,
  loading: false,
  details: null,
  breakdown: null,
  error: null,
}

function inspectorDataReducer(
  state: InspectorDataState,
  action: InspectorDataAction,
): InspectorDataState {
  switch (action.type) {
    case 'start':
      // Retain same-node details during filter refreshes so the drawer does not flash empty.
      return state.nodeId === action.nodeId
        ? { ...state, loading: true, error: null }
        : { nodeId: action.nodeId, loading: true, details: null, breakdown: null, error: null }
    case 'success':
      return {
        nodeId: action.nodeId,
        loading: false,
        details: action.details,
        breakdown: action.breakdown,
        error: null,
      }
    case 'failure':
      return { ...state, nodeId: action.nodeId, loading: false, error: action.message }
  }
}

interface UseInspectorDataOptions {
  nodeId: string | undefined
  nodeLabel: NodeLabel | undefined
  filters: QueryFilters
  loaders: InspectorLoaders
}

/**
 * Loads details and an optional prevalence breakdown for the selected node.
 * Same-node refreshes retain the previous details to avoid an empty-drawer flash;
 * cleanup ignores stale responses, and expanded row limits are remembered per node.
 */
export function useInspectorData({
  nodeId,
  nodeLabel,
  filters,
  loaders,
}: UseInspectorDataOptions) {
  const [breakdownLimits, setBreakdownLimits] = useState<Record<string, number>>({})
  const [inspectorData, dispatchInspectorData] = useReducer(
    inspectorDataReducer,
    INITIAL_INSPECTOR_DATA,
  )

  const breakdownLimit =
    nodeId === undefined
      ? DEFAULT_BREAKDOWN_LIMIT
      : (breakdownLimits[nodeId] ?? DEFAULT_BREAKDOWN_LIMIT)

  useEffect(() => {
    if (nodeId === undefined || nodeLabel === undefined) {
      return
    }

    let active = true
    dispatchInspectorData({ type: 'start', nodeId })

    const detailsPromise = loaders.loadDetails(nodeId, nodeLabel, filters)
    const breakdownPromise =
      nodeLabel === 'ResistanceGene' || nodeLabel === 'Pathogen'
        ? loaders.loadBreakdown(nodeId, nodeLabel, filters, breakdownLimit)
        : Promise.resolve(null)

    void Promise.all([detailsPromise, breakdownPromise])
      .then(([details, breakdown]) => {
        if (active) {
          dispatchInspectorData({ type: 'success', nodeId, details, breakdown })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          dispatchInspectorData({
            type: 'failure',
            nodeId,
            message: error instanceof Error ? error.message : String(error),
          })
        }
      })

    return () => {
      active = false
    }
  }, [breakdownLimit, filters, loaders, nodeId, nodeLabel])

  const showAllBreakdownRows = useCallback(
    (limit: number) => {
      if (nodeId === undefined) {
        return
      }

      setBreakdownLimits((current) => ({ ...current, [nodeId]: limit }))
    },
    [nodeId],
  )

  // Reducer state can lag a selection change by one render. Key every exposed value
  // by node ID so details from the previous selection never appear under the new one.
  const inspectorDataMatchesNode = nodeId !== undefined && inspectorData.nodeId === nodeId
  const detailsNode =
    inspectorDataMatchesNode && inspectorData.details !== null
      ? inspectorData.details.node
      : undefined

  return {
    detailsNode,
    details: detailsNode === undefined ? null : inspectorData.details,
    breakdown: detailsNode === undefined ? null : inspectorData.breakdown,
    error: inspectorDataMatchesNode ? inspectorData.error : null,
    isLoading: inspectorDataMatchesNode && inspectorData.loading,
    showAllBreakdownRows,
  }
}
