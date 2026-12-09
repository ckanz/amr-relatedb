// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App, UseAppOptions } from '@modelcontextprotocol/ext-apps/react'
import type { GraphCanvasProps } from '../../components/GraphCanvas'
import type { InspectorLoaders, NodeDetails, PrevalenceBreakdown } from '../../types/inspector'
import { DEFAULT_GRAPH_DISPLAY_OPTIONS, type GraphData, type GraphNode } from '../../types/amr'
import { makeDefaultFilters } from '../../test/componentTestUtils'
import { GraphLayerBar } from '../../components/graph/GraphLayerBar'
import { McpWidget } from '../../mcp-widget'

const hostMocks = vi.hoisted(() => ({
  app: {
    ontoolresult: undefined as ((result: unknown) => void) | undefined,
    updateModelContext: vi.fn(),
    callServerTool: vi.fn(),
    sendSizeChanged: vi.fn(),
  },
  options: null as UseAppOptions | null,
  canvasProps: vi.fn(),
  inspectorProps: vi.fn(),
  hostStyles: vi.fn(),
}))

vi.mock('@modelcontextprotocol/ext-apps/react', () => ({
  useApp: (options: UseAppOptions) => {
    hostMocks.options = options
    options.onAppCreated?.(hostMocks.app as unknown as App)
    return { app: hostMocks.app as unknown as App, isConnected: true, error: null }
  },
  useHostStyles: hostMocks.hostStyles,
  useDocumentTheme: () => 'dark',
}))

vi.mock('../../components/GraphCanvas', () => ({
  default: (props: GraphCanvasProps) => {
    hostMocks.canvasProps(props)
    return (
      <div data-testid="graph-canvas">
        <span data-testid="node-count">{props.graphState.nodes.size}</span>
        <span data-testid="rel-count">{props.graphState.relationships.size}</span>
        <GraphLayerBar
          displayOptions={props.displayOptions}
          onDisplayOptionsChange={props.onDisplayOptionsChange}
          counts={{ drugClasses: 0, mechanisms: 0 }}
        />
        <button type="button" onClick={() => props.onLayoutChange('circular')}>
          Use circular layout
        </button>
        <button type="button" onClick={() => props.graphState.setSelectedNodeId('pathogen-1')}>
          Select pathogen
        </button>
        <button type="button" onDoubleClick={() => props.expansion.expand('pathogen-1')}>
          Expand pathogen
        </button>
      </div>
    )
  },
}))

vi.mock('../../components/InspectorDrawer', () => ({
  default: (props: { graphState: GraphCanvasProps['graphState']; loaders: InspectorLoaders }) => {
    hostMocks.inspectorProps(props)
    return <div data-testid="selected-node">{props.graphState.selectedNodeId ?? 'none'}</div>
  },
}))

const pathogen: GraphNode = {
  id: 'pathogen-1',
  label: 'Pathogen',
  properties: { name: 'Klebsiella pneumoniae', isPriority: true },
}
const pathogenDetails: NodeDetails = {
  node: pathogen,
  neighborCounts: { HARBORS: 1 },
  harbors: { total: 1, matching: 1, plasmidBorne: 1 },
}
const pathogenPrevalence: PrevalenceBreakdown = { rows: [], totalMatching: 0 }

const gene: GraphNode = {
  id: 'gene-1',
  label: 'ResistanceGene',
  properties: { name: 'KPC-2' },
}
const mechanism: GraphNode = {
  id: 'mechanism-1',
  label: 'Mechanism',
  properties: { name: 'hydrolysis' },
}
const initialGraph: GraphData = {
  nodes: [pathogen, gene],
  rels: [
    {
      id: 'rel-1',
      from: pathogen.id,
      to: gene.id,
      type: 'HARBORS',
      properties: { perfectPct: 100 },
    },
  ],
}
const expansionGraph: GraphData = {
  nodes: [mechanism],
  rels: [
    {
      id: 'rel-2',
      from: gene.id,
      to: mechanism.id,
      type: 'USES_MECHANISM',
      properties: {},
    },
  ],
}
const toolFilters = {
  priorityOnly: false,
  minPrevalence: 1,
  includeStrictVariants: true,
  maxNodes: 1000,
}
const defaultFilters = makeDefaultFilters()

function emitToolResult(result: unknown) {
  act(() => {
    hostMocks.app.ontoolresult?.(result)
  })
}

function initialToolResult() {
  return {
    content: [{ type: 'text', text: 'graph' }],
    structuredContent: {
      graph: initialGraph,
      filters: toolFilters,
      nodeDetails: { [pathogen.id]: pathogenDetails },
      prevalence: { [pathogen.id]: pathogenPrevalence },
      truncated: false,
      elapsedMs: 4,
    },
  }
}

function latestCanvasProps(): GraphCanvasProps {
  const props = hostMocks.canvasProps.mock.calls.at(-1)?.[0] as GraphCanvasProps | undefined
  if (props === undefined) {
    throw new Error('GraphCanvas was not rendered')
  }
  return props
}

function latestInspectorLoaders(): InspectorLoaders {
  const props = hostMocks.inspectorProps.mock.calls.at(-1)?.[0]
  if (props === undefined) {
    throw new Error('InspectorDrawer was not rendered')
  }
  return props.loaders
}

beforeEach(() => {
  hostMocks.app.ontoolresult = undefined
  hostMocks.app.updateModelContext.mockReset().mockResolvedValue({})
  hostMocks.app.callServerTool.mockReset()
  hostMocks.app.sendSizeChanged.mockReset().mockResolvedValue(undefined)
  hostMocks.options = null
  hostMocks.canvasProps.mockClear()
  hostMocks.inspectorProps.mockClear()
  hostMocks.hostStyles.mockClear()
})

afterEach(cleanup)

describe('MCP widget', () => {
  it('registers before connection and hydrates graph, filters, layout and display props', () => {
    render(<McpWidget />)

    expect(hostMocks.options).toMatchObject({
      appInfo: { name: 'amr-graph-explorer', version: '0.0.0' },
      capabilities: {},
    })
    expect(hostMocks.app.ontoolresult).toEqual(expect.any(Function))
    expect(hostMocks.hostStyles).toHaveBeenCalledWith(hostMocks.app)
    expect(latestCanvasProps()).toMatchObject({
      isReady: true,
      layout: 'forceDirected',
      displayOptions: DEFAULT_GRAPH_DISPLAY_OPTIONS,
    })

    emitToolResult(initialToolResult())

    expect(screen.getByTestId('node-count').textContent).toBe('2')
    expect(screen.getByTestId('rel-count').textContent).toBe('1')
    expect(latestCanvasProps().filters).toEqual({
      priorityOnly: false,
      minPrevalence: 1,
      includeStrictVariants: true,
      maxNodes: 100,
    })
    expect(latestCanvasProps().layout).toBe('forceDirected')
    expect(latestCanvasProps().displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    expect(document.querySelector('.mcp-widget')?.classList.contains('ndl-theme-dark')).toBe(true)
  })

  it('announces the minimum height to the host on connect', () => {
    render(<McpWidget />)

    expect(hostMocks.app.sendSizeChanged).toHaveBeenCalledWith({ height: 560 })
  })

  it('hydrates layout and displayOptions from valid server hints', () => {
    render(<McpWidget />)
    const result = initialToolResult()

    emitToolResult({
      ...result,
      structuredContent: {
        ...result.structuredContent,
        layout: 'hierarchical',
        displayOptions: {
          showDrugClasses: true,
          showMechanisms: false,
          plasmidOnly: true,
        },
      },
    })

    expect(latestCanvasProps().layout).toBe('hierarchical')
    expect(latestCanvasProps().displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      plasmidOnly: true,
    })
    expect(
      screen.getByRole('button', { name: /Spreadable only/ }).getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('merges partial hints over defaults and ignores malformed ones', () => {
    render(<McpWidget />)
    const result = initialToolResult()

    emitToolResult({
      ...result,
      structuredContent: {
        ...result.structuredContent,
        layout: 'spiral',
        displayOptions: { showMechanisms: true, plasmidOnly: 'yes' },
      },
    })

    expect(latestCanvasProps().layout).toBe('forceDirected')
    expect(latestCanvasProps().displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
    })
  })

  it('lets the user toggle layer pills and layouts after hints, until a new result arrives', () => {
    render(<McpWidget />)
    emitToolResult(initialToolResult())

    const mechanisms = screen.getByRole('button', { name: /How it resists/ })
    expect(mechanisms.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(mechanisms)
    fireEvent.click(screen.getByRole('button', { name: 'Use circular layout' }))

    expect(
      screen.getByRole('button', { name: /How it resists/ }).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(latestCanvasProps().displayOptions.showMechanisms).toBe(true)
    expect(latestCanvasProps().layout).toBe('circular')

    const result = initialToolResult()
    emitToolResult({
      ...result,
      structuredContent: { ...result.structuredContent, layout: 'hierarchical' },
    })
    expect(latestCanvasProps().displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    expect(latestCanvasProps().layout).toBe('hierarchical')
  })

  it('opens the inspector and sends the selected node label, name and id to the model', async () => {
    render(<McpWidget />)
    emitToolResult(initialToolResult())

    fireEvent.click(screen.getByRole('button', { name: 'Select pathogen' }))

    expect(screen.getByTestId('selected-node').textContent).toBe(pathogen.id)
    await waitFor(() => expect(hostMocks.app.updateModelContext).toHaveBeenCalledOnce())
    const update = hostMocks.app.updateModelContext.mock.calls[0][0] as {
      content: Array<{ text: string }>
    }
    expect(update.content[0].text).toContain('Pathogen')
    expect(update.content[0].text).toContain('Klebsiella pneumoniae')
    expect(update.content[0].text).toContain(pathogen.id)
  })

  it('serves real Inspector snapshots through the injected loaders', async () => {
    render(<McpWidget />)
    emitToolResult(initialToolResult())
    const loaders = latestInspectorLoaders()

    await expect(loaders.loadDetails(pathogen.id, pathogen.label, defaultFilters)).resolves.toEqual(
      pathogenDetails,
    )
    await expect(
      loaders.loadBreakdown(pathogen.id, pathogen.label, defaultFilters, 25),
    ).resolves.toEqual(pathogenPrevalence)
  })

  it('expands through expand_node with the injected limit and filters, then merges neighbors', async () => {
    hostMocks.app.callServerTool.mockResolvedValue({
      content: [{ type: 'text', text: 'neighbors' }],
      structuredContent: {
        graph: expansionGraph,
        filters: toolFilters,
        nodeDetails: {},
        prevalence: {},
        truncated: true,
        elapsedMs: 7,
      },
    })
    render(<McpWidget />)
    emitToolResult(initialToolResult())
    fireEvent.click(screen.getByRole('button', { name: /Spreadable only/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Use circular layout' }))

    fireEvent.doubleClick(screen.getByRole('button', { name: 'Expand pathogen' }))

    await waitFor(() =>
      expect(hostMocks.app.callServerTool).toHaveBeenCalledWith({
        name: 'expand_node',
        arguments: {
          nodeId: pathogen.id,
          limit: 50,
          priorityOnly: false,
          minPrevalence: 1,
          includeStrictVariants: true,
        },
      }),
    )
    await waitFor(() => expect(screen.getByTestId('node-count').textContent).toBe('3'))
    expect(screen.getByTestId('rel-count').textContent).toBe('2')
    expect(latestCanvasProps().layout).toBe('circular')
    expect(latestCanvasProps().displayOptions.plasmidOnly).toBe(true)
    expect(latestCanvasProps().expansion.truncationNotice).toContain('first 50 relationships')
  })

  it('ignores results without structuredContent and preserves the empty state', () => {
    render(<McpWidget />)

    emitToolResult({ content: [{ type: 'text', text: 'Markdown-only result' }] })

    expect(screen.getByTestId('node-count').textContent).toBe('0')
    expect(screen.getByTestId('rel-count').textContent).toBe('0')
    expect(latestCanvasProps().filters.maxNodes).toBe(100)
    expect(hostMocks.app.callServerTool).not.toHaveBeenCalled()
  })
})
