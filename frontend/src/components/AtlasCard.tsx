import { useEffect, useMemo, useReducer } from 'react'
import { GraphLabel, ReadOnlyTag, Skeleton, Typography } from '@neo4j-ndl/react'
import type { NvlOptions } from '@neo4j-nvl/base'
import { StaticPictureWrapper } from '@neo4j-nvl/react'
import { getAtlasCardGraph, type AtlasHubSummary } from '../db/atlasQueries'
import { toNvlNode, toNvlRelationship } from '../graph/nvlStyling'
import { LABEL_COLORS, type GraphData, type QueryFilters } from '../types/amr'

export interface AtlasCardProps {
  summary: AtlasHubSummary
  filters: QueryFilters
  onSelectHub: (summary: AtlasHubSummary) => void
}

type AtlasCardState =
  | { status: 'loading' }
  | { status: 'success'; graph: GraphData }
  | { status: 'error'; message: string }

type AtlasCardAction =
  | { type: 'start' }
  | { type: 'success'; graph: GraphData }
  | { type: 'failure'; message: string }

const NVL_OPTIONS: NvlOptions = {
  layout: 'circular',
  disableWebGL: true,
  disableTelemetry: true,
}

function atlasCardReducer(_state: AtlasCardState, action: AtlasCardAction): AtlasCardState {
  switch (action.type) {
    case 'start':
      return { status: 'loading' }
    case 'success':
      return { status: 'success', graph: action.graph }
    case 'failure':
      return { status: 'error', message: action.message }
  }
}

export function AtlasCard({ summary, filters, onSelectHub }: AtlasCardProps) {
  const [state, dispatch] = useReducer(atlasCardReducer, { status: 'loading' })
  const { priorityOnly, minPrevalence, includeStrictVariants, maxNodes } = filters
  const queryFilters = useMemo<QueryFilters>(
    () => ({ priorityOnly, minPrevalence, includeStrictVariants, maxNodes }),
    [priorityOnly, minPrevalence, includeStrictVariants, maxNodes],
  )

  useEffect(() => {
    let active = true
    dispatch({ type: 'start' })

    void getAtlasCardGraph(summary.id, summary.label, queryFilters, 30)
      .then((graph) => {
        if (active) {
          dispatch({ type: 'success', graph })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          dispatch({
            type: 'failure',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      })

    return () => {
      active = false
    }
  }, [queryFilters, summary.id, summary.label])

  const graph = state.status === 'success' ? state.graph : null
  const nodes = useMemo(() => graph?.nodes.map((node) => toNvlNode(node, { compact: true })) ?? [], [graph])
  const rels = useMemo(
    () => graph?.rels.map((rel) => toNvlRelationship(rel, queryFilters, { compact: true })) ?? [],
    [graph, queryFilters],
  )

  return (
    <button
      type="button"
      className="atlas-card"
      aria-label={`Open ${summary.name} in Canvas`}
      onClick={() => onSelectHub(summary)}
    >
      <span className="atlas-card-header">
        <Typography as="span" variant="title-4" className="atlas-card-title">
          {summary.name}
        </Typography>
        <span className="atlas-card-badges">
          <GraphLabel as="span" type="node" size="small" color={LABEL_COLORS[summary.label]}>
            {summary.label}
          </GraphLabel>
          {summary.isPriority && <ReadOnlyTag size="small">Priority</ReadOnlyTag>}
        </span>
      </span>

      <span className="atlas-card-thumbnail">
        {state.status === 'loading' && (
          <span className="atlas-card-loading" role="status" aria-label="Loading graph preview">
            <Skeleton width="100%" height="100%" />
          </span>
        )}
        {state.status === 'error' && (
          <span className="atlas-card-message atlas-card-error" role="alert">
            Graph preview unavailable: {state.message}
          </span>
        )}
        {state.status === 'success' && state.graph.rels.length === 0 && (
          <span className="atlas-card-message">No matching relationships for current filters</span>
        )}
        {state.status === 'success' && state.graph.rels.length > 0 && (
          <StaticPictureWrapper
            nodes={nodes}
            rels={rels}
            width={480}
            height={300}
            format="svg"
            nvlOptions={NVL_OPTIONS}
          />
        )}
      </span>

      <Typography as="span" variant="body-small" className="atlas-card-metrics">
        {summary.geneCount} {summary.geneCount === 1 ? 'gene' : 'genes'} ·{' '}
        {summary.plasmidBorneCount} plasmid-borne ({summary.plasmidSharePct.toFixed(1)}%)
      </Typography>
    </button>
  )
}

export default AtlasCard
