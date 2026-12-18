import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { App } from '@modelcontextprotocol/ext-apps'
import { useApp, useHostStyles } from '@modelcontextprotocol/ext-apps/react'
import '@neo4j-ndl/base/lib/neo4j-ds-styles.css'
import './index.css'
import './styles/index.css'
import './mcp-widget.css'
import { ExplorerCanvas } from './components/ExplorerCanvas'
import { useExplorerState, type ExplorerDataSource } from './hooks/useExplorerState'
import { useHostTheme } from './hooks/useHostTheme'
import { useSystemTheme } from './hooks/useSystemTheme'
import { version as frontendVersion } from '../package.json'
import {
  isNodeDetails,
  isPrevalenceBreakdown,
  parseToolResult,
  toolErrorMessage,
  type WidgetStructuredContent,
} from './mcp/payloadValidation'
import { expansionRequestArguments } from './mcp/expansionRequest'
import { resolveTheme } from './theme'
import type { InspectorLoaders } from './types/inspector'

/** Minimum widget height announced to the host; VS Code caps inline iframes around 520-600px. */
const MIN_WIDGET_HEIGHT_PX = 560

/**
 * MCP host-facing graph explorer. It mounts the same shared explorer shell as
 * the app's Canvas tab (`useExplorerState` + `ExplorerCanvas`); only the data
 * source (host `expand_node` calls and tool-result snapshots instead of the
 * in-browser database) and the theme source (host → system → dark) differ.
 * Server hints act like the app's query-type defaults: layouts apply through
 * the shared rule unless the user picked one, display options persist across
 * results, and protected nodes come from the server's `protectedNodeIds` hint.
 */
export function McpWidget() {
  const appRef = useRef<App | null>(null)
  const [structuredContent, setStructuredContent] = useState<WidgetStructuredContent | null>(null)

  const fetchNeighborhood = useCallback<ExplorerDataSource['fetchNeighborhood']>(
    async (nodeId, _label, filters, limit) => {
      const currentApp = appRef.current
      if (currentApp === null) {
        throw new Error('The MCP host is not connected.')
      }

      const result = await currentApp.callServerTool({
        name: 'expand_node',
        // Uncapped like the app's Max tier: `expansionRequestArguments` omits
        // the limit for the `UNLIMITED_ROWS` budget, which the server treats
        // as no row cap.
        arguments: expansionRequestArguments(nodeId, filters, limit),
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

  const dataSource = useMemo<ExplorerDataSource>(
    () => ({ fetchNeighborhood, loaders }),
    [fetchNeighborhood, loaders],
  )
  const explorer = useExplorerState({ dataSource })
  const { applyResult, graphState } = explorer
  const { nodes, selectedNodeId, setSelectedNodeId } = graphState

  const handleToolResult = useCallback(
    (result: unknown) => {
      const nextContent = parseToolResult(result)
      if (nextContent === null) {
        return
      }

      setStructuredContent(nextContent)
      // Hints flow through the shared shell rules: the suggested layout loses
      // to a user pick, display options merge over the persisted ones, and
      // protected nodes come from the server hint (empty when none applies).
      applyResult({
        graph: nextContent.graph,
        suggestedLayout: nextContent.layout,
        displayOptionsHint: nextContent.displayOptions,
        protectedNodeIds: nextContent.protectedNodeIds ?? [],
      })
      setSelectedNodeId(null)
    },
    [applyResult, setSelectedNodeId],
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
  useHostStyles(app, app?.getHostContext())
  // Theme priority: the host's applied theme, then the system scheme, then dark.
  const hostTheme = useHostTheme()
  const systemTheme = useSystemTheme()
  const theme = resolveTheme([hostTheme, systemTheme])

  // Announce the minimum height on connect: hosts like VS Code size the inline iframe
  // from our size notifications, and autoResize would otherwise measure the small
  // initial iframe height and never grow it.
  useEffect(() => {
    void app?.sendSizeChanged({ height: MIN_WIDGET_HEIGHT_PX }).catch(() => undefined)
  }, [app])

  useEffect(() => {
    if (app === null || selectedNodeId === null) {
      return
    }

    const node = nodes.get(selectedNodeId)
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
  }, [app, nodes, selectedNodeId])

  return (
    <div className={`app-shell mcp-widget ndl-theme-${theme}`}>
      <ExplorerCanvas
        explorer={explorer}
        isReady
        emptyStateDescription="Select or expand a node after the host loads a graph."
        as="main"
        theme={theme}
      />
    </div>
  )
}

const rootElement = document.getElementById('root')
if (rootElement !== null) {
  createRoot(rootElement).render(<McpWidget />)
}
