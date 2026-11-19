import { Fragment, useCallback, useEffect, useReducer, useState } from 'react'
import { Banner, Drawer, FilledButton, ReadOnlyTag } from '@neo4j-ndl/react'
import {
  expandNodeNeighborhood,
  getNodeDetails,
  getPrevalenceBreakdown,
  type NodeDetails,
  type PrevalenceBreakdown,
  type PrevalenceBreakdownRow,
} from '../db/queries'
import type { GraphStateApi } from '../hooks/useGraphState'
import { LABEL_COLORS, type GraphNode, type NodeLabel, type QueryFilters } from '../types/amr'
import {
  aroUrl,
  breakdownDistribution,
  DEFAULT_BREAKDOWN_LIMIT,
  formatPercent,
  formatPropertyLabel,
  getGeneModels,
  MISSING_VALUE,
  neighborCountSentences,
} from './inspectorHelpers'

const MODEL_PROPERTY_KEYS = new Set(['modelIds', 'modelNames', 'modelTypes'])
const BREAKDOWN_COLUMN_COUNT = 10

interface InspectorDrawerProps {
  filters: QueryFilters
  graphState: GraphStateApi
  onQueryElapsed: (elapsedMs: number) => void
}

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
      return {
        nodeId: action.nodeId,
        loading: true,
        details: null,
        breakdown: null,
        error: null,
      }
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

function labelTagColor(label: NodeLabel) {
  return { backgroundColor: LABEL_COLORS[label], color: '#fff' }
}

function renderPropertyValue(key: string, value: unknown) {
  if (value === null || value === undefined || value === '') {
    return MISSING_VALUE
  }

  if (key === 'aroAccession' && typeof value === 'string') {
    const url = aroUrl(value)
    if (url !== null) {
      return (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {value}
        </a>
      )
    }
  }

  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }

  if (Array.isArray(value)) {
    return value.length === 0 ? MISSING_VALUE : value.map((item) => String(item)).join(', ')
  }

  if (typeof value === 'object') {
    return JSON.stringify(value)
  }

  return String(value)
}

function PropertiesTable({ node }: { node: GraphNode }) {
  const isGene = node.label === 'ResistanceGene'
  const propertyEntries = Object.entries(node.properties).filter(
    ([key]) => !(isGene && MODEL_PROPERTY_KEYS.has(key)),
  )
  const models = isGene ? getGeneModels(node.properties) : []

  return (
    <table className="inspector-properties">
      <tbody>
        {propertyEntries.map(([key, value]) => (
          <tr key={key}>
            <th scope="row">{formatPropertyLabel(key)}</th>
            <td>{renderPropertyValue(key, value)}</td>
          </tr>
        ))}
        {isGene && (
          <tr>
            <th scope="row">Models</th>
            <td>
              {models.length === 0 ? (
                MISSING_VALUE
              ) : (
                <table className="inspector-models">
                  <thead>
                    <tr>
                      <th scope="col">ID</th>
                      <th scope="col">Name</th>
                      <th scope="col">Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {models.map((model, index) => (
                      <tr key={`${model.modelId}-${index}`}>
                        <td>{model.modelId === '' ? MISSING_VALUE : model.modelId}</td>
                        <td>{model.modelName === '' ? MISSING_VALUE : model.modelName}</td>
                        <td>{model.modelType ?? MISSING_VALUE}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

interface BreakdownTableProps {
  rows: PrevalenceBreakdownRow[]
  filters: QueryFilters
  expandedRowKey: string | null
  onToggleRow: (rowKey: string | null) => void
}

function BreakdownTable({
  rows,
  filters,
  expandedRowKey,
  onToggleRow,
}: BreakdownTableProps) {
  const activeModeLabel = filters.includeStrictVariants ? 'strict variant' : 'perfect'
  const otherModeLabel = filters.includeStrictVariants ? 'perfect' : 'strict variant'

  return (
    <>
      <p className="inspector-muted">
        Distribution columns show {activeModeLabel} values. Expand a row or hover a distribution
        value to see the {otherModeLabel} values.
      </p>
      <div className="inspector-breakdown-scroll">
        <table className="inspector-breakdown">
          <thead>
            <tr>
              <th scope="col">Counterpart</th>
              <th scope="col">Perfect %</th>
              <th scope="col">Perfect source</th>
              <th scope="col">Strict variant %</th>
              <th scope="col">Strict variant source</th>
              <th scope="col">Chromosome %</th>
              <th scope="col">Plasmid %</th>
              <th scope="col">WGS %</th>
              <th scope="col">Genomic island %</th>
              <th scope="col">
                <span className="inspector-visually-hidden">Mode details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const rowKey = row.counterpartId
              const isExpanded = expandedRowKey === rowKey
              const active = breakdownDistribution(row, filters.includeStrictVariants)
              const other = breakdownDistribution(row, !filters.includeStrictVariants)
              const otherModeTitle = `${otherModeLabel}: Chromosome ${formatPercent(
                other.chromosome,
              )}, Plasmid ${formatPercent(other.plasmid)}, WGS ${formatPercent(
                other.wgs,
              )}, Genomic island ${formatPercent(other.genomicIsland)}`

              return (
                <Fragment key={rowKey}>
                  <tr>
                    <th scope="row">
                      {row.isPriority && (
                        <span
                          className="inspector-priority-marker"
                          title="Priority pathogen"
                          aria-label="Priority pathogen"
                        >
                          ★
                        </span>
                      )}
                      {row.counterpartName}
                    </th>
                    <td>{formatPercent(row.perfectPct)}</td>
                    <td>{row.perfectSource ?? MISSING_VALUE}</td>
                    <td>{formatPercent(row.strictVariantPct)}</td>
                    <td>{row.strictVariantSource ?? MISSING_VALUE}</td>
                    <td title={otherModeTitle}>{formatPercent(active.chromosome)}</td>
                    <td title={otherModeTitle}>{formatPercent(active.plasmid)}</td>
                    <td title={otherModeTitle}>{formatPercent(active.wgs)}</td>
                    <td title={otherModeTitle}>{formatPercent(active.genomicIsland)}</td>
                    <td>
                      <button
                        type="button"
                        className="inspector-breakdown-toggle"
                        aria-expanded={isExpanded}
                        onClick={() => onToggleRow(isExpanded ? null : rowKey)}
                      >
                        {isExpanded ? 'Hide' : `Show ${otherModeLabel}`}
                      </button>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="inspector-breakdown-detail">
                      <td colSpan={BREAKDOWN_COLUMN_COUNT}>
                        <strong>
                          {otherModeLabel === 'perfect' ? 'Perfect' : 'Strict variant'} mode:
                        </strong>{' '}
                        Chromosome {formatPercent(other.chromosome)} · Plasmid{' '}
                        {formatPercent(other.plasmid)} · WGS {formatPercent(other.wgs)} · Genomic
                        island {formatPercent(other.genomicIsland)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function InspectorDrawer({ filters, graphState, onQueryElapsed }: InspectorDrawerProps) {
  const { nodes, selectedNodeId, setSelectedNodeId, merge } = graphState
  const selectedNode = selectedNodeId === null ? undefined : nodes.get(selectedNodeId)
  const nodeId = selectedNode?.id
  const nodeLabel = selectedNode?.label

  const [breakdownLimits, setBreakdownLimits] = useState<Record<string, number>>({})
  const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null)
  const [isExpanding, setIsExpanding] = useState(false)
  const [expandFailure, setExpandFailure] = useState<{ nodeId: string; message: string } | null>(
    null,
  )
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

    const detailsPromise = getNodeDetails(nodeId, nodeLabel, filters)
    const breakdownPromise =
      nodeLabel === 'ResistanceGene' || nodeLabel === 'Pathogen'
        ? getPrevalenceBreakdown(nodeId, nodeLabel, filters, breakdownLimit)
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
  }, [breakdownLimit, filters, nodeId, nodeLabel])

  const handleExpandedChange = useCallback(
    (expanded: boolean) => {
      if (!expanded) {
        setSelectedNodeId(null)
      }
    },
    [setSelectedNodeId],
  )

  const handleToggleRow = useCallback((rowKey: string | null) => {
    setExpandedRowKey(rowKey)
  }, [])

  const handleShowAll = useCallback(
    (limit: number) => {
      if (nodeId === undefined) {
        return
      }

      setBreakdownLimits((current) => ({ ...current, [nodeId]: limit }))
    },
    [nodeId],
  )

  const handleExpandNeighbors = useCallback(() => {
    if (selectedNode === undefined || isExpanding) {
      return
    }

    setIsExpanding(true)
    setExpandFailure(null)

    void expandNodeNeighborhood(selectedNode.id, selectedNode.label, filters)
      .then((result) => {
        merge(result.data)
        onQueryElapsed(result.elapsedMs)
      })
      .catch((error: unknown) => {
        setExpandFailure({
          nodeId: selectedNode.id,
          message: error instanceof Error ? error.message : String(error),
        })
      })
      .finally(() => {
        setIsExpanding(false)
      })
  }, [filters, isExpanding, merge, onQueryElapsed, selectedNode])

  const inspectorDataMatchesNode =
    nodeId !== undefined && inspectorData.nodeId === nodeId
  const detailsNode =
    inspectorDataMatchesNode && inspectorData.details !== null
      ? inspectorData.details.node
      : undefined
  const displayNode = detailsNode ?? selectedNode
  const isOpen = selectedNode !== undefined
  const details = detailsNode === undefined ? null : inspectorData.details
  const breakdown = detailsNode === undefined ? null : inspectorData.breakdown
  const inspectorError = inspectorDataMatchesNode ? inspectorData.error : null
  const isLoadingDetails = inspectorDataMatchesNode && inspectorData.loading
  const name = displayNode?.properties.name
  const displayName = typeof name === 'string' && name !== '' ? name : (displayNode?.id ?? '')
  const isGene = displayNode?.label === 'ResistanceGene'
  const isPathogen = displayNode?.label === 'Pathogen'
  const isPriorityPathogen =
    isPathogen === true && displayNode?.properties.isPriority === true
  const harbors = details?.harbors
  const neighborSentences =
    details === null ? [] : neighborCountSentences(details.neighborCounts)
  const canExpand = displayNode !== undefined
  const expandError =
    expandFailure !== null && expandFailure.nodeId === nodeId ? expandFailure.message : null

  return (
    <Drawer
      className="inspector-drawer"
      type="push"
      position="right"
      isExpanded={isOpen}
      onExpandedChange={handleExpandedChange}
      isCloseable
      ariaLabel="Node inspector"
    >
      <Drawer.Header>
        {displayNode === undefined ? (
          'Node inspector'
        ) : (
          <div className="inspector-header">
            <div className="inspector-badges">
              <ReadOnlyTag size="small" style={labelTagColor(displayNode.label)}>
                {displayNode.label}
              </ReadOnlyTag>
              {isPriorityPathogen && (
                <ReadOnlyTag size="small" color="3">
                  Priority pathogen
                </ReadOnlyTag>
              )}
              {isGene === true && harbors !== undefined && harbors.plasmidBorne > 0 && (
                <ReadOnlyTag size="small" color="4">
                  Mobile resistance (plasmid-borne)
                </ReadOnlyTag>
              )}
            </div>
            <h2 className="inspector-title">{displayName}</h2>
          </div>
        )}
      </Drawer.Header>
      <Drawer.Body>
        {displayNode === undefined ? null : (
          <div className="inspector-content">
            {inspectorError !== null && (
              <Banner variant="danger" isAlert>
                Failed to load node details: {inspectorError}
              </Banner>
            )}
            {isLoadingDetails && (
              <p className="inspector-muted" role="status">
                Loading node details…
              </p>
            )}
            {details !== null && (
              <>
                <section className="inspector-section" aria-label="Connection summary">
                  <h3>Connections</h3>
                  {neighborSentences.length === 0 ? (
                    <p className="inspector-muted">No connections found.</p>
                  ) : (
                    <ul className="inspector-neighbor-sentences">
                      {neighborSentences.map((sentence) => (
                        <li key={sentence}>{sentence}</li>
                      ))}
                    </ul>
                  )}
                  <p>
                    Matching current filters: {harbors?.matching ?? 0} of {harbors?.total ?? 0}
                  </p>
                  {isGene === true && harbors !== undefined && harbors.plasmidBorne > 0 && (
                    <p>
                      Plasmid-borne in {harbors.plasmidBorne} of {harbors.matching} matching
                      pathogens
                    </p>
                  )}
                </section>
                <section className="inspector-section" aria-label="Node properties">
                  <h3>Properties</h3>
                  <PropertiesTable node={details.node} />
                </section>
                {(isGene === true || isPathogen === true) && breakdown !== null && (
                  <section className="inspector-section" aria-label="Prevalence breakdown">
                    <h3>Prevalence breakdown</h3>
                    {breakdown.rows.length === 0 ? (
                      <p className="inspector-muted">
                        No HARBORS relationships match the current filters.
                      </p>
                    ) : (
                      <>
                        <BreakdownTable
                          rows={breakdown.rows}
                          filters={filters}
                          expandedRowKey={expandedRowKey}
                          onToggleRow={handleToggleRow}
                        />
                        {breakdown.rows.length < breakdown.totalMatching && (
                          <FilledButton
                            size="small"
                            onClick={() => handleShowAll(breakdown.totalMatching)}
                          >
                            Show all ({breakdown.totalMatching})
                          </FilledButton>
                        )}
                      </>
                    )}
                  </section>
                )}
              </>
            )}
            {expandError !== null && (
              <div className="inspector-section">
                <Banner
                  variant="danger"
                  isAlert
                  isCloseable
                  onClose={() => setExpandFailure(null)}
                >
                  Failed to expand neighbors: {expandError}
                </Banner>
              </div>
            )}
          </div>
        )}
      </Drawer.Body>
      <Drawer.Actions>
        <FilledButton
          size="small"
          onClick={handleExpandNeighbors}
          isDisabled={!canExpand || isExpanding}
          isLoading={isExpanding}
          loadingMessage="Expanding neighbors"
        >
          Expand Neighbors
        </FilledButton>
      </Drawer.Actions>
    </Drawer>
  )
}

export default InspectorDrawer
