import { useCallback, useState } from 'react'
import {
  Banner,
  Box,
  Divider,
  Drawer,
  FilledButton,
  Tabs,
  Typography,
} from '@neo4j-ndl/react'
import { ShareOutlineIcon } from '@neo4j-ndl/react/icons'
import type { GraphStateApi } from '../hooks/useGraphState'
import { useInspectorData } from '../hooks/useInspectorData'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import type { QueryFilters } from '../types/amr'
import type { InspectorLoaders } from '../types/inspector'
import { BreakdownTable } from './inspector/BreakdownTable'
import { InspectorHeader } from './inspector/InspectorHeader'
import { PropertiesTable } from './inspector/PropertiesTable'
import { neighborCountSentences } from './inspectorHelpers'

interface InspectorDrawerProps {
  filters: QueryFilters
  graphState: GraphStateApi
  expansion: NodeExpansionApi
  loaders: InspectorLoaders
}

export function InspectorDrawer({ filters, graphState, expansion, loaders }: InspectorDrawerProps) {
  const { nodes, selectedNodeId, setSelectedNodeId } = graphState
  const selectedNode = selectedNodeId === null ? undefined : nodes.get(selectedNodeId)
  const nodeId = selectedNode?.id
  const [expandedSelection, setExpandedSelection] = useState<{
    nodeId: string | undefined
    rowKey: string | null
  }>({ nodeId: undefined, rowKey: null })
  const [tabSelection, setTabSelection] = useState<{
    nodeId: string | undefined
    activeTab: 'overview' | 'prevalence'
  }>({ nodeId: undefined, activeTab: 'overview' })
  const {
    detailsNode,
    details,
    breakdown,
    error: inspectorError,
    isLoading: isLoadingDetails,
    showAllBreakdownRows,
  } = useInspectorData({ nodeId, nodeLabel: selectedNode?.label, filters, loaders })

  const activeTab = tabSelection.nodeId === nodeId ? tabSelection.activeTab : 'overview'
  const expandedRowKey =
    expandedSelection.nodeId === nodeId ? expandedSelection.rowKey : null
  const setActiveTab = useCallback(
    (nextTab: 'overview' | 'prevalence') => {
      setTabSelection({ nodeId, activeTab: nextTab })
    },
    [nodeId],
  )

  const handleExpandedChange = useCallback(
    (expanded: boolean) => {
      if (!expanded) {
        setSelectedNodeId(null)
      }
    },
    [setSelectedNodeId],
  )
  const handleToggleRow = useCallback(
    (rowKey: string | null) => {
      setExpandedSelection({ nodeId, rowKey })
    },
    [nodeId],
  )
  const isExpanding = nodeId !== undefined && expansion.expandingIds.has(nodeId)
  const { expand } = expansion
  const handleExpandNeighbors = useCallback(() => {
    if (nodeId !== undefined && !isExpanding) {
      expand(nodeId)
    }
  }, [expand, isExpanding, nodeId])

  const displayNode = detailsNode ?? selectedNode
  const isOpen = selectedNode !== undefined
  const isGene = displayNode?.label === 'ResistanceGene'
  const isPathogen = displayNode?.label === 'Pathogen'
  const isPrevalenceAvailable = isGene === true || isPathogen === true
  const visibleTab =
    activeTab === 'prevalence' && !isPrevalenceAvailable ? 'overview' : activeTab
  const harbors = details?.harbors
  const descriptionValue = details?.node.properties.description
  const description =
    typeof descriptionValue === 'string' && descriptionValue.trim() !== ''
      ? descriptionValue.trim()
      : null
  const neighborSentences =
    details === null ? [] : neighborCountSentences(details.neighborCounts)
  const canExpand = displayNode !== undefined

  return (
    <Drawer
      className="inspector-drawer"
      type="push"
      position="right"
      isExpanded={isOpen}
      onExpandedChange={handleExpandedChange}
      isCloseable
      isResizeable
      resizeableProps={{ minWidth: '22rem', maxWidth: '48rem' }}
      ariaLabel="Node inspector"
    >
      <Drawer.Header>
        <InspectorHeader node={displayNode} harbors={harbors} />
      </Drawer.Header>
      <Drawer.Body>
        {displayNode === undefined ? null : (
          <div className="inspector-content">
            {inspectorError !== null && (
              <Banner variant="danger" isAlert>
                Unable to load node details: {inspectorError}
              </Banner>
            )}
            {isLoadingDetails && (
              <p className="inspector-muted" role="status">
                {details === null ? 'Loading node details…' : 'Refreshing for current filters…'}
              </p>
            )}
            {details !== null && (
              <>
                <Tabs
                  value={visibleTab}
                  onChange={(value) => {
                    if (value === 'overview' || value === 'prevalence') {
                      setActiveTab(value)
                    }
                  }}
                  size="small"
                  onBackground="default"
                >
                  <Tabs.Tab id="overview">Overview</Tabs.Tab>
                  <Tabs.Tab
                    id="prevalence"
                    isDisabled={!isPrevalenceAvailable}
                    trailingContent={
                      isPrevalenceAvailable && breakdown !== null ? (
                        <Tabs.Badge>{breakdown.totalMatching}</Tabs.Badge>
                      ) : undefined
                    }
                  >
                    Prevalence
                  </Tabs.Tab>
                </Tabs>
                <Tabs.TabPanel value={visibleTab} tabId="overview">
                  <div className="inspector-tab-content">
                    {description !== null && (
                      <>
                        <section
                          className="inspector-section inspector-description"
                          aria-label="Description"
                        >
                          <Typography as="p" variant="body-medium">
                            {description}
                          </Typography>
                        </section>
                        <Divider />
                      </>
                    )}
                    <section className="inspector-section" aria-label="Connection summary">
                      <Typography as="h3" variant="subheading-medium">
                        Connections
                      </Typography>
                      <div className="inspector-stat-grid">
                        <Box className="inspector-stat" padding="12" borderRadius="lg">
                          <Typography variant="title-2">{harbors?.matching ?? 0}</Typography>
                          <Typography variant="body-small" className="inspector-muted">
                            Matching
                          </Typography>
                        </Box>
                        <Box className="inspector-stat" padding="12" borderRadius="lg">
                          <Typography variant="title-2">{harbors?.total ?? 0}</Typography>
                          <Typography variant="body-small" className="inspector-muted">
                            Total HARBORS
                          </Typography>
                        </Box>
                        {isGene === true && (
                          <Box className="inspector-stat" padding="12" borderRadius="lg">
                            <Typography variant="title-2">{harbors?.plasmidBorne ?? 0}</Typography>
                            <Typography variant="body-small" className="inspector-muted">
                              Plasmid-borne
                            </Typography>
                          </Box>
                        )}
                      </div>
                      {neighborSentences.length === 0 ? (
                        <Typography variant="body-small" className="inspector-muted">
                          No connections found.
                        </Typography>
                      ) : (
                        <ul className="inspector-neighbor-sentences">
                          {neighborSentences.map((sentence) => (
                            <li key={sentence}>{sentence}</li>
                          ))}
                        </ul>
                      )}
                    </section>
                    <Divider />
                    <section className="inspector-section" aria-label="Node properties">
                      <Typography as="h3" variant="subheading-medium">
                        Properties
                      </Typography>
                      <PropertiesTable node={details.node} />
                    </section>
                  </div>
                </Tabs.TabPanel>
                <Tabs.TabPanel value={visibleTab} tabId="prevalence">
                  <section
                    className="inspector-section inspector-tab-content"
                    aria-label="Prevalence breakdown"
                  >
                    <Typography as="h3" variant="subheading-medium">
                      Prevalence breakdown
                    </Typography>
                    {breakdown === null || breakdown.rows.length === 0 ? (
                      <Typography variant="body-small" className="inspector-muted">
                        No HARBORS relationships match the current filters.
                      </Typography>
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
                            onClick={() => showAllBreakdownRows(breakdown.totalMatching)}
                          >
                            Show all ({breakdown.totalMatching})
                          </FilledButton>
                        )}
                      </>
                    )}
                  </section>
                </Tabs.TabPanel>
              </>
            )}
          </div>
        )}
      </Drawer.Body>
      <Drawer.Actions>
        <FilledButton
          size="small"
          isFluid
          leadingVisual={<ShareOutlineIcon />}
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
