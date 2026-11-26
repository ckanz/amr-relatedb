import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { App } from '@modelcontextprotocol/ext-apps'
import {
  useApp,
  useDocumentTheme,
  useHostStyles,
} from '@modelcontextprotocol/ext-apps/react'
import '@neo4j-ndl/base/lib/neo4j-ds-styles.css'
import './index.css'
import './styles/index.css'
import './mcp-widget.css'
import GraphCanvas from './components/GraphCanvas'
import InspectorDrawer from './components/InspectorDrawer'
import { useGraphState } from './hooks/useGraphState'
import { useNodeExpansion, type NodeExpansionApi } from './hooks/useNodeExpansion'
import { version as frontendVersion } from '../package.json'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  DEFAULT_QUERY_FILTERS,
  type GraphData,
  type GraphNode,
  type GraphRel,
  type LayoutMode,
  type NodeLabel,
  type QueryFilters,
} from './types/amr'
import type { GraphQueryResult } from './types/graphQuery'
import type {
  InspectorLoaders,
  NodeDetails,
  PrevalenceBreakdown,
} from './types/inspector'
import { isRecord } from './utils/typeGuards'

const NODE_LABELS = new Set<NodeLabel>([
  'Pathogen',
  'ResistanceGene',
  'DrugClass',
  'Mechanism',
])

interface WidgetStructuredContent {
  graph: GraphData
  filters: Partial<QueryFilters>
  nodeDetails: Record<string, unknown>
  prevalence: Record<string, unknown>
  truncated: boolean
  elapsedMs: number
}

function isGraphNode(value: unknown): value is GraphNode {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    NODE_LABELS.has(value.label as NodeLabel) &&
    isRecord(value.properties)
  )
}

function isGraphRel(value: unknown): value is GraphRel {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.from === 'string' &&
    typeof value.to === 'string' &&
    typeof value.type === 'string' &&
    isRecord(value.properties)
  )
}

/** Accepts only complete graph arrays with recognized labels and record-valued properties. */
function parseGraph(value: unknown): GraphData | null {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.rels)) {
    return null
  }
  if (!value.nodes.every(isGraphNode) || !value.rels.every(isGraphRel)) {
    return null
  }

  return { nodes: value.nodes, rels: value.rels }
}

/** Copies only recognized, correctly typed filters; omitted values use app defaults. */
function parseFilters(value: unknown): Partial<QueryFilters> {
  if (!isRecord(value)) {
    return {}
  }

  const filters: Partial<QueryFilters> = {}
  if (typeof value.priorityOnly === 'boolean') {
    filters.priorityOnly = value.priorityOnly
  }
  if (typeof value.minPrevalence === 'number' && Number.isFinite(value.minPrevalence)) {
    filters.minPrevalence = value.minPrevalence
  }
  if (typeof value.includeStrictVariants === 'boolean') {
    filters.includeStrictVariants = value.includeStrictVariants
  }
  return filters
}

/**
 * Validates untrusted host data at the iframe boundary. A malformed graph invalidates
 * the whole result; optional filters and inspector snapshots are isolated so bad fields
 * cannot coerce graph values or introduce wrongly typed settings. Missing optional data
 * falls back to defaults, and inspector loaders validate their per-node snapshots again.
 */
function parseToolResult(result: unknown): WidgetStructuredContent | null {
  if (!isRecord(result) || !isRecord(result.structuredContent)) {
    return null
  }

  const structuredContent = result.structuredContent
  const graph = parseGraph(structuredContent.graph)
  if (graph === null) {
    return null
  }

  const elapsedMs = structuredContent.elapsedMs ?? structuredContent.elapsed_ms
  return {
    graph,
    filters: parseFilters(structuredContent.filters),
    nodeDetails: isRecord(structuredContent.nodeDetails) ? structuredContent.nodeDetails : {},
    prevalence: isRecord(structuredContent.prevalence) ? structuredContent.prevalence : {},
    truncated: structuredContent.truncated === true,
    elapsedMs: typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) ? elapsedMs : 0,
  }
}

/** Validates the node and summary counts before a host snapshot reaches the inspector. */
function isNodeDetails(value: unknown): value is NodeDetails {
  return (
    isRecord(value) &&
    isGraphNode(value.node) &&
    isRecord(value.neighborCounts) &&
    isRecord(value.harbors) &&
    typeof value.harbors.total === 'number' &&
    typeof value.harbors.matching === 'number' &&
    typeof value.harbors.plasmidBorne === 'number'
  )
}

// Breakdown rows are rendered through null-safe formatting helpers, so the boundary
// checks the container contract here and leaves per-measurement formatting to them.
function isPrevalenceBreakdown(value: unknown): value is PrevalenceBreakdown {
  return (
    isRecord(value) && Array.isArray(value.rows) && typeof value.totalMatching === 'number'
  )
}

function toolErrorMessage(result: unknown): string {
  if (isRecord(result) && Array.isArray(result.content)) {
    const text = result.content
      .map((item) => (isRecord(item) && typeof item.text === 'string' ? item.text : ''))
      .filter(Boolean)
      .join('\n')
    if (text !== '') {
      return text
    }
  }
  return 'The expand_node tool did not return a valid graph.'
}

/**
 * MCP host-facing graph explorer. It renders only validated tool payloads, forwards
 * expansion requests to the host, and reads inspector data from the latest snapshots.
 */
export function McpWidget() {
  const graphState = useGraphState()
  const { replace, selectedNodeId, setSelectedNodeId } = graphState
  const appRef = useRef<App | null>(null)
  const expansionRef = useRef<NodeExpansionApi | null>(null)
  const [structuredContent, setStructuredContent] = useState<WidgetStructuredContent | null>(null)
  const [layout, setLayout] = useState<LayoutMode>('hierarchical')
  const [displayOptions] = useState(() => ({ ...DEFAULT_GRAPH_DISPLAY_OPTIONS }))

  const handleToolResult = useCallback(
    (result: unknown) => {
      const nextContent = parseToolResult(result)
      if (nextContent === null) {
        return
      }

      expansionRef.current?.invalidate()
      setStructuredContent(nextContent)
      replace(nextContent.graph)
      setSelectedNodeId(null)
    },
    [replace, setSelectedNodeId],
  )

  const onAppCreated = useCallback(
    (app: App) => {
      appRef.current = app
      // Register before useApp connects: initial tool results can arrive with the handshake.
      app.ontoolresult = handleToolResult
    },
    [handleToolResult],
  )

  const { app } = useApp({
    appInfo: { name: 'amr-graph-explorer', version: frontendVersion },
    capabilities: {},
    onAppCreated,
  })
  useHostStyles(app)
  const theme = useDocumentTheme()

  const filters = useMemo<QueryFilters>(
    () => ({
      ...DEFAULT_QUERY_FILTERS,
      ...structuredContent?.filters,
      maxNodes: 100,
    }),
    [structuredContent],
  )

  const fetchNeighborhood = useCallback(
    async (
      nodeId: string,
      _label: NodeLabel,
      expansionFilters: QueryFilters,
      limit: number,
    ): Promise<GraphQueryResult> => {
      const currentApp = appRef.current
      if (currentApp === null) {
        throw new Error('The MCP host is not connected.')
      }

      const result = await currentApp.callServerTool({
        name: 'expand_node',
        arguments: {
          nodeId,
          limit,
          priorityOnly: expansionFilters.priorityOnly,
          minPrevalence: expansionFilters.minPrevalence,
          includeStrictVariants: expansionFilters.includeStrictVariants,
        },
      })
      const nextContent = parseToolResult(result)
      if (result.isError === true || nextContent === null) {
        throw new Error(toolErrorMessage(result))
      }

      // Expansion responses are also the latest source of inspector snapshots.
      setStructuredContent(nextContent)
      return {
        data: nextContent.graph,
        truncated: nextContent.truncated,
        elapsedMs: nextContent.elapsedMs,
      }
    },
    [],
  )
  const recordQueryElapsed = useCallback(() => {}, [])
  const expansion = useNodeExpansion(graphState, filters, recordQueryElapsed, fetchNeighborhood)
  useEffect(() => {
    expansionRef.current = expansion
  }, [expansion])

  const loaders = useMemo<InspectorLoaders>(() => {
    const nodeDetails = structuredContent?.nodeDetails ?? {}
    const prevalence = structuredContent?.prevalence ?? {}

    return {
      loadDetails: async (nodeId) => {
        const details = nodeDetails[nodeId]
        if (!isNodeDetails(details)) {
          throw new Error(`Node details are unavailable for ${nodeId}.`)
        }
        return details
      },
      loadBreakdown: async (nodeId) => {
        const breakdown = prevalence[nodeId]
        return isPrevalenceBreakdown(breakdown) ? breakdown : { rows: [], totalMatching: 0 }
      },
    }
  }, [structuredContent])

  useEffect(() => {
    if (app === null || selectedNodeId === null) {
      return
    }

    const node = graphState.nodes.get(selectedNodeId)
    if (node === undefined) {
      return
    }

    const nodeName = typeof node.properties.name === 'string' ? node.properties.name : node.id
    void app
      .updateModelContext({
        content: [
          {
            type: 'text',
            text: `Selected AMR graph node\nLabel: ${node.label}\nName: ${nodeName}\nID: ${node.id}`,
          },
        ],
      })
      .catch(() => undefined)
  }, [app, graphState.nodes, selectedNodeId])

  return (
    <div className={`app-shell mcp-widget ndl-theme-${theme}`}>
      <main className="app-canvas-region">
        <GraphCanvas
          filters={filters}
          isReady
          graphState={graphState}
          expansion={expansion}
          layout={layout}
          onLayoutChange={setLayout}
          displayOptions={displayOptions}
          emptyStateDescription="Select or expand a node after the host loads a graph."
        />
        <InspectorDrawer
          filters={filters}
          graphState={graphState}
          expansion={expansion}
          loaders={loaders}
        />
      </main>
    </div>
  )
}

const rootElement = document.getElementById('root')
if (rootElement !== null) {
  createRoot(rootElement).render(<McpWidget />)
}
