import { useMemo } from 'react'
import { GraphLabel, ReadOnlyTag, Skeleton, Typography } from '@neo4j-ndl/react'
import type { NvlOptions } from '@neo4j-nvl/base'
import { StaticPictureWrapper } from '@neo4j-nvl/react'
import { getAtlasCardGraph, type AtlasHubSummary } from '../db/atlasQueries'
import { toNvlNode, toNvlRelationship } from '../graph/nvlStyling'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { LABEL_COLORS, type QueryFilters } from '../types/amr'

export interface AtlasCardProps {
  summary: AtlasHubSummary
  filters: QueryFilters
  onSelectHub: (summary: AtlasHubSummary) => void
}

// A full Atlas page mounts up to 24 StaticPictureWrappers at once. With WebGL rendering each
// card creates its own WebGL context, which can exceed the browser's context limit ("Too many
// active WebGL contexts"), so thumbnails render on the CPU and are rasterized via
// `getImageDataUrl`. NVL mutates this object during construction (it may add `disableWebGL`
// after probing WebGL support), so it must stay extensible. A frozen object makes
// StaticPictureWrapper throw.
const NVL_OPTIONS: NvlOptions = {
  layout: 'forceDirected',
  renderer: 'canvas',
  disableWebGL: true,
  disableWebWorkers: true,
  disableTelemetry: true,
}

export function AtlasCard({ summary, filters, onSelectHub }: AtlasCardProps) {
  const { priorityOnly, minPrevalence, includeStrictVariants, maxNodes } = filters
  const queryFilters = useMemo<QueryFilters>(
    () => ({ priorityOnly, minPrevalence, includeStrictVariants, maxNodes }),
    [priorityOnly, minPrevalence, includeStrictVariants, maxNodes],
  )

  const { status, data: graph, error } = useAsyncResource(
    () => getAtlasCardGraph(summary.id, summary.label, queryFilters, 30),
    [queryFilters, summary.id, summary.label],
  )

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
        {status === 'loading' && (
          <span className="atlas-card-loading" role="status" aria-label="Loading graph preview">
            <Skeleton width="100%" height="100%" />
          </span>
        )}
        {status === 'error' && (
          <span className="atlas-card-message atlas-card-error" role="alert">
            Graph preview unavailable: {error}
          </span>
        )}
        {status === 'success' && graph?.rels.length === 0 && (
          <span className="atlas-card-message">No matching relationships for current filters</span>
        )}
        {status === 'success' && graph !== null && graph.rels.length > 0 && (
          <StaticPictureWrapper
            nodes={nodes}
            rels={rels}
            width={480}
            height={300}
            format="png"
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
