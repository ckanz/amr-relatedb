import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { App } from '@modelcontextprotocol/ext-apps'
import { useApp, useDocumentTheme, useHostStyles } from '@modelcontextprotocol/ext-apps/react'
import '@neo4j-ndl/base/lib/neo4j-ds-styles.css'
import './index.css'
import './styles/index.css'
import './mcp-widget.css'
import GraphWorkspace from './components/GraphWorkspace'
import { useGraphState } from './hooks/useGraphState'
import { useNodeExpansion, type NodeExpansionApi } from './hooks/useNodeExpansion'
import { version as frontendVersion } from '../package.json'
import {
  isNodeDetails,
  isPrevalenceBreakdown,
  parseToolResult,
  toolErrorMessage,
  type WidgetStructuredContent,
} from './mcp/payloadValidation'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  DEFAULT_QUERY_FILTERS,
  type GraphDisplayOptions,
  type LayoutMode,
  type NodeLabel,
  type QueryFilters,
} from './types/amr'
import type { GraphQueryResult } from './types/graphQuery'
import type { InspectorLoaders } from './types/inspector'

const DEFAULT_WIDGET_LAYOUT: LayoutMode = 'forceDirected'

/** Minimum widget height announced to the host; VS Code caps inline iframes around 520-600px. */
const MIN_WIDGET_HEIGHT_PX = 560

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
  const [layout, setLayout] = useState<LayoutMode>(DEFAULT_WIDGET_LAYOUT)
  const [displayOptions, setDisplayOptions] = useState<GraphDisplayOptions>(() => ({
    ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
  }))

  const handleToolResult = useCallback(
    (result: unknown) => {
      const nextContent = parseToolResult(result)
      if (nextContent === null) {
        return
      }

      expansionRef.current?.invalidate()
      setStructuredContent(nextContent)
      // Hints apply to new tool results only; expand_node keeps the user's layout and layers.
      setLayout(nextContent.layout ?? DEFAULT_WIDGET_LAYOUT)
      setDisplayOptions({ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, ...nextContent.displayOptions })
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

  // Announce the minimum height on connect: hosts like VS Code size the inline iframe
  // from our size notifications, and autoResize would otherwise measure the small
  // initial iframe height and never grow it.
  useEffect(() => {
    void app?.sendSizeChanged({ height: MIN_WIDGET_HEIGHT_PX }).catch(() => undefined)
  }, [app])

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
      <GraphWorkspace
        as="main"
        filters={filters}
        isReady
        graphState={graphState}
        expansion={expansion}
        loaders={loaders}
        layout={layout}
        onLayoutChange={setLayout}
        displayOptions={displayOptions}
        onDisplayOptionsChange={setDisplayOptions}
        emptyStateDescription="Select or expand a node after the host loads a graph."
      />
    </div>
  )
}

const rootElement = document.getElementById('root')
if (rootElement !== null) {
  createRoot(rootElement).render(<McpWidget />)
}
