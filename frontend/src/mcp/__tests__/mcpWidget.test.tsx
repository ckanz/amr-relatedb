// @vitest-environment jsdom

import { useCallback, useMemo } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App, UseAppOptions } from '@modelcontextprotocol/ext-apps/react'
import type { GraphCanvasProps } from '../../components/GraphCanvas'
import type { InspectorLoaders, NodeDetails, PrevalenceBreakdown } from '../../types/inspector'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  EXPLORER_QUERY_FILTERS,
  type GraphData,
  type GraphNode,
} from '../../types/amr'
import { makeDefaultFilters } from '../../test/componentTestUtils'
import { installMatchMedia, type MatchMediaMock } from '../../test/matchMediaMock'
import { GraphKey } from '../../components/graph/GraphKey'
import { GraphBackdrop } from '../../components/graph/GraphBackdrop'
import { useVisibleGraph } from '../../hooks/useVisibleGraph'
import { computePathogenPinMap } from '../../graph/pathogenAnchors'
import { collectBackdropLandmarks } from '../../graph/pathogenBackdrop'
import { McpWidget } from '../../mcp-widget'

const hostMocks = vi.hoisted(() => ({
  app: {
    ontoolresult: undefined as ((result: unknown) => void) | undefined,
    updateModelContext: vi.fn(),
    callServerTool: vi.fn(),
    sendSizeChanged: vi.fn(),
    getHostContext: vi.fn(),
  },
  options: null as UseAppOptions | null,
  canvasProps: vi.fn(),
  inspectorProps: vi.fn(),
  hostStyles: vi.fn(),
  /** Live viewport snapshot the mocked canvas reports to the mural (NVL pan/zoom). */
  viewport: { zoom: 1, panX: 0, panY: 0 },
  /** Latest mural handle, used to simulate NVL repaint events. */
  backdropHandle: null as { repaint: () => void; settle: () => void } | null,
  // Stable readers, like the real canvas's memoized callbacks: re-renders alone
  // (e.g. a theme class change) must not be what repaints the backdrop.
  getViewport: () => ({ ...hostMocks.viewport }),
}))

vi.mock('@modelcontextprotocol/ext-apps/react', () => ({
  useApp: (options: UseAppOptions) => {
    hostMocks.options = options
    options.onAppCreated?.(hostMocks.app as unknown as App)
    return { app: hostMocks.app as unknown as App, isConnected: true, error: null }
  },
  useHostStyles: hostMocks.hostStyles,
}))

vi.mock('../../components/GraphCanvas', () => ({
  default: function MockGraphCanvas(props: GraphCanvasProps) {
    hostMocks.canvasProps(props)
    // Mirror the real canvas: pinned pathogens become mural landmarks painted
    // behind the NVL container, using the production anchor and landmark code.
    // Memoized like the real canvas, so a re-render alone never repaints the backdrop.
    const { nodes, relationships } = props.graphState
    const { nodes: visibleNodes, relationships: visibleRelationships } = useVisibleGraph(
      nodes,
      relationships,
      props.filters,
      props.displayOptions,
      props.protectedNodeIds,
    )
    const forceDirected = props.layout === 'forceDirected'
    const pinMap = useMemo(
      () => computePathogenPinMap(Array.from(visibleNodes.values()), forceDirected),
      [visibleNodes, forceDirected],
    )
    const landmarks = useMemo(
      () => collectBackdropLandmarks(visibleNodes, pinMap, visibleRelationships, props.filters),
      [visibleNodes, pinMap, visibleRelationships, props.filters],
    )
    const backdropRelationships = useMemo(
      () => Array.from(visibleRelationships.values(), (relationship) => ({
        source: relationship.from,
        target: relationship.to,
      })),
      [visibleRelationships],
    )
    // NVL positions once the layout settles: the pinned pathogens sit on their anchors.
    const getNodes = useCallback(
      () => new Map(landmarks.map((landmark) => [landmark.id, { x: landmark.x, y: landmark.y, radius: 38 }])),
      [landmarks],
    )
    const placementKey = useMemo(
      () => `${props.layout}|${[...nodes.keys()].sort().join(',')}`,
      [props.layout, nodes],
    )
    return (
      <div data-testid="graph-canvas">
        <div className="graph-nvl-container">
          <GraphBackdrop
            ref={(handle: { repaint: () => void; settle: () => void } | null) => {
              hostMocks.backdropHandle = handle
            }}
            landmarks={landmarks}
            getViewport={hostMocks.getViewport}
            getNodes={getNodes}
            relationships={backdropRelationships}
            placementKey={placementKey}
          />
        </div>
        <span data-testid="node-count">{props.graphState.nodes.size}</span>
        <span data-testid="rel-count">{props.graphState.relationships.size}</span>
        <GraphKey
          displayOptions={props.displayOptions}
          onDisplayOptionsChange={props.onDisplayOptionsChange}
          filters={props.filters}
          counts={{ pathogens: 0, resistanceGenes: 0, drugClasses: 0, mechanisms: 0 }}
        />
        <button type="button" onClick={() => props.onLayoutChange('circular')}>
          Use circular layout
        </button>
        {/* Mirrors NVL onZoomAndPan: the viewport moves, then the mural repaints. */}
        <button
          type="button"
          onClick={() => {
            hostMocks.viewport = {
              zoom: hostMocks.viewport.zoom * 1.5,
              panX: hostMocks.viewport.panX + 100,
              panY: hostMocks.viewport.panY + 60,
            }
            hostMocks.backdropHandle?.repaint()
          }}
        >
          Pan and zoom graph
        </button>
        <button type="button" onClick={() => props.graphState.setSelectedNodeId('pathogen-1')}>
          Select pathogen
        </button>
        {/* Node stand-in: the real canvas wires no double-click handler, so this element
            deliberately has none either — expanding is only reachable via the button
            below, which mirrors the Inspector's "Expand neighbors" button. */}
        <div data-testid="canvas-node">Klebsiella pneumoniae</div>
        <button type="button" onClick={() => props.expansion.expand('pathogen-1')}>
          Expand neighbors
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
  priorityOnly: true,
  minPrevalence: 0.25,
  includeStrictVariants: false,
  maxNodes: 100,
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

function widgetTheme(): string | null {
  const shell = document.querySelector<HTMLElement>('.mcp-widget')
  return shell?.className.match(/ndl-theme-(dark|light)/)?.[1] ?? null
}

/** Normalizes the canvas's protected-node IDs for assertions. */
function protectedNodeIds(): string[] {
  return Array.from(latestCanvasProps().protectedNodeIds ?? [])
}

/** Simulates the host applying its theme through the ext-apps SDK. */
function applyHostTheme(theme: 'light' | 'dark' | null): void {
  act(() => {
    if (theme === null) {
      document.documentElement.removeAttribute('data-theme')
    } else {
      document.documentElement.setAttribute('data-theme', theme)
    }
  })
}

const fakeMuralContext = () => ({
  clearRect: vi.fn(),
  setTransform: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  quadraticCurveTo: vi.fn(),
  closePath: vi.fn(),
  stroke: vi.fn(),
  fill: vi.fn(),
  fillRect: vi.fn(),
  strokeText: vi.fn(),
  fillText: vi.fn(),
  font: '',
  textAlign: '',
  textBaseline: '',
  lineJoin: '',
  lineWidth: 0,
  strokeStyle: '',
  fillStyle: '',
  globalAlpha: 1,
})

// jsdom cannot produce a 2D context; substitute a recording fake for every test,
// because the mocked canvas mounts the real mural whenever pathogens are pinned.
let muralContext: ReturnType<typeof fakeMuralContext>
const originalGetContext = HTMLCanvasElement.prototype.getContext

function muralCanvas(): HTMLCanvasElement {
  const canvas = document.querySelector<HTMLCanvasElement>('canvas.graph-backdrop')
  if (canvas === null) {
    throw new Error('The backdrop canvas was not rendered')
  }
  return canvas
}

/** Gives the mural a container box that differs from the jsdom window (1024x768). */
function giveMuralSize(canvas: HTMLCanvasElement, width: number, height: number): void {
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => height })
}

/** Comparison snapshot pinning the given pathogens around one shared resistance gene. */
function muralToolResult(names: readonly string[]) {
  const pathogens: GraphNode[] = names.map((name, index) => ({
    id: `path-mural-${index + 1}`,
    label: 'Pathogen',
    properties: { name, isPriority: true },
  }))
  return {
    content: [{ type: 'text', text: 'comparison' }],
    structuredContent: {
      graph: {
        nodes: [...pathogens, gene],
        rels: pathogens.map((pathogen, index) => ({
          id: `rel-mural-${index + 1}`,
          from: pathogen.id,
          to: gene.id,
          type: 'HARBORS',
          properties: {},
        })),
      } satisfies GraphData,
      filters: toolFilters,
      protectedNodeIds: pathogens.map((pathogen) => pathogen.id),
      nodeDetails: {},
      prevalence: {},
      truncated: false,
      elapsedMs: 5,
    },
  }
}

/** Expected compact title/subtitle content for the shared comparison fixture. */
function expectedCompactMural(names: readonly string[]): string[] {
  return names.flatMap((name) => [
    name,
    'WHO Priority · 1 gene · 0 drug classes · 0% plasmid',
  ])
}

/** Expected rounded field-card content for the shared comparison fixture. */
function expectedFieldCardMural(names: readonly string[]): string[] {
  return names.flatMap((name) => [
    name,
    'WHO Priority · 1 gene · 0 drug classes',
    'Plasmid: 0% · 0/1 HARBORS',
    'Signature: none in active view',
  ])
}

beforeEach(() => {
  hostMocks.app.ontoolresult = undefined
  hostMocks.app.updateModelContext.mockReset().mockResolvedValue({})
  hostMocks.app.callServerTool.mockReset()
  hostMocks.app.sendSizeChanged.mockReset().mockResolvedValue(undefined)
  hostMocks.app.getHostContext.mockReset()
  hostMocks.options = null
  hostMocks.canvasProps.mockClear()
  hostMocks.inspectorProps.mockClear()
  hostMocks.hostStyles.mockClear()
  hostMocks.viewport = { zoom: 1, panX: 0, panY: 0 }
  hostMocks.backdropHandle = null
  document.documentElement.removeAttribute('data-theme')
  muralContext = fakeMuralContext()
  HTMLCanvasElement.prototype.getContext = ((
    contextId: unknown,
  ) =>
    contextId === '2d'
      ? (muralContext as unknown as CanvasRenderingContext2D)
      : null) as typeof originalGetContext
})

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext
  document.documentElement.removeAttribute('data-theme')
  cleanup()
})

describe('MCP widget', () => {
  it('registers before connection and hydrates the graph through the shared explorer shell', () => {
    render(<McpWidget />)

    expect(hostMocks.options).toMatchObject({
      appInfo: { name: 'amr-graph-explorer', version: '0.0.0' },
      capabilities: {},
    })
    expect(hostMocks.app.ontoolresult).toEqual(expect.any(Function))
    expect(hostMocks.hostStyles).toHaveBeenCalledWith(hostMocks.app, undefined)
    expect(latestCanvasProps()).toMatchObject({
      isReady: true,
      layout: 'forceDirected',
      displayOptions: DEFAULT_GRAPH_DISPLAY_OPTIONS,
    })

    emitToolResult(initialToolResult())

    expect(screen.getByTestId('node-count').textContent).toBe('2')
    expect(screen.getByTestId('rel-count').textContent).toBe('1')
    // The widget uses the app's "show everything" filters; server filter
    // payloads are informational and never override the explorer filters.
    expect(latestCanvasProps().filters).toBe(EXPLORER_QUERY_FILTERS)
    expect(latestCanvasProps().layout).toBe('forceDirected')
    expect(latestCanvasProps().displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    expect(protectedNodeIds()).toEqual([])
  })

  it('announces the minimum height to the host on connect', () => {
    render(<McpWidget />)

    expect(hostMocks.app.sendSizeChanged).toHaveBeenCalledWith({ height: 560 })
  })

  it('hydrates layout, display options, and protected nodes from valid server hints', () => {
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
        protectedNodeIds: [pathogen.id, gene.id],
      },
    })

    expect(latestCanvasProps().layout).toBe('hierarchical')
    expect(latestCanvasProps().displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      plasmidOnly: true,
    })
    expect(protectedNodeIds()).toEqual([pathogen.id, gene.id])
    expect(
      screen.getByRole('button', { name: /Spreadable only/ }).getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('merges partial hints over the current options and ignores malformed ones', () => {
    render(<McpWidget />)
    const result = initialToolResult()

    emitToolResult({
      ...result,
      structuredContent: {
        ...result.structuredContent,
        layout: 'spiral',
        displayOptions: { showMechanisms: true, plasmidOnly: 'yes' },
        protectedNodeIds: [pathogen.id, 42],
      },
    })

    expect(latestCanvasProps().layout).toBe('forceDirected')
    expect(latestCanvasProps().displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
    })
    // Non-string entries are dropped so a bad value cannot smuggle an
    // arbitrary object into the protected set; the valid ID stays protected.
    expect(protectedNodeIds()).toEqual([pathogen.id])
  })

  it('keeps user layout picks and layer toggles across new results', () => {
    render(<McpWidget />)
    emitToolResult(initialToolResult())

    const mechanisms = screen.getByRole('button', { name: /Mechanism/ })
    expect(mechanisms.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(mechanisms)
    fireEvent.click(screen.getByRole('button', { name: 'Use circular layout' }))

    expect(
      screen.getByRole('button', { name: /Mechanism/ }).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(latestCanvasProps().displayOptions.showMechanisms).toBe(true)
    expect(latestCanvasProps().layout).toBe('circular')

    // A new result suggests a layout and layers; the user's picks must stick.
    const result = initialToolResult()
    emitToolResult({
      ...result,
      structuredContent: {
        ...result.structuredContent,
        layout: 'hierarchical',
        displayOptions: { plasmidOnly: true },
      },
    })
    expect(latestCanvasProps().layout).toBe('circular')
    expect(latestCanvasProps().displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
      plasmidOnly: true,
    })

    // Without an explicit hint, options keep persisting untouched.
    emitToolResult(initialToolResult())
    expect(latestCanvasProps().displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
      plasmidOnly: true,
    })
  })

  it('resets protected nodes on a new result and keeps them across expansions', async () => {
    hostMocks.app.callServerTool.mockResolvedValue({
      content: [{ type: 'text', text: 'neighbors' }],
      structuredContent: {
        graph: expansionGraph,
        filters: toolFilters,
        nodeDetails: {},
        prevalence: {},
        truncated: false,
        elapsedMs: 7,
      },
    })
    render(<McpWidget />)

    const result = initialToolResult()
    emitToolResult({
      ...result,
      structuredContent: {
        ...result.structuredContent,
        protectedNodeIds: [pathogen.id],
      },
    })
    expect(protectedNodeIds()).toEqual([pathogen.id])

    // Expansions merge into the current view: protection must survive them.
    fireEvent.click(screen.getByRole('button', { name: 'Expand neighbors' }))
    await waitFor(() => expect(screen.getByTestId('node-count').textContent).toBe('3'))
    expect(protectedNodeIds()).toEqual([pathogen.id])

    // A new tool result replaces the view, so its own hint applies instead.
    emitToolResult(initialToolResult())
    expect(protectedNodeIds()).toEqual([])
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

  it('expands uncapped through expand_node with the explorer filters, then merges neighbors', async () => {
    hostMocks.app.callServerTool.mockResolvedValue({
      content: [{ type: 'text', text: 'neighbors' }],
      structuredContent: {
        graph: expansionGraph,
        filters: toolFilters,
        nodeDetails: {},
        prevalence: {},
        truncated: false,
        elapsedMs: 7,
      },
    })
    render(<McpWidget />)
    emitToolResult(initialToolResult())
    fireEvent.click(screen.getByRole('button', { name: /Spreadable only/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Use circular layout' }))

    fireEvent.click(screen.getByRole('button', { name: 'Expand neighbors' }))

    // No limit argument: expansions are uncapped like the app's Max tier, and
    // the "show everything" explorer filters are forwarded to the server.
    await waitFor(() =>
      expect(hostMocks.app.callServerTool).toHaveBeenCalledWith({
        name: 'expand_node',
        arguments: {
          nodeId: pathogen.id,
          priorityOnly: false,
          minPrevalence: 0,
          includeStrictVariants: true,
        },
      }),
    )
    await waitFor(() => expect(screen.getByTestId('node-count').textContent).toBe('3'))
    expect(screen.getByTestId('rel-count').textContent).toBe('2')
    // Expansions never touch layout, layers, or protection.
    expect(latestCanvasProps().layout).toBe('circular')
    expect(latestCanvasProps().displayOptions.plasmidOnly).toBe(true)
    expect(latestCanvasProps().expansion.truncationNotice).toBeNull()
  })

  it('does not expand or change the graph when a node is double-clicked', () => {
    render(<McpWidget />)
    emitToolResult(initialToolResult())

    // The canvas wires no double-click handler: the gesture must be inert.
    fireEvent.doubleClick(screen.getByTestId('canvas-node'))
    fireEvent.doubleClick(screen.getByTestId('graph-canvas'))

    expect(hostMocks.app.callServerTool).not.toHaveBeenCalled()
    expect(screen.getByTestId('node-count').textContent).toBe('2')
    expect(screen.getByTestId('rel-count').textContent).toBe('1')
    expect(screen.getByTestId('selected-node').textContent).toBe('none')
  })

  it('ignores results without structuredContent and preserves the empty state', () => {
    render(<McpWidget />)

    emitToolResult({ content: [{ type: 'text', text: 'Markdown-only result' }] })

    expect(screen.getByTestId('node-count').textContent).toBe('0')
    expect(screen.getByTestId('rel-count').textContent).toBe('0')
    expect(latestCanvasProps().filters).toBe(EXPLORER_QUERY_FILTERS)
    expect(hostMocks.app.callServerTool).not.toHaveBeenCalled()
  })

  it('renders the layered backdrop for a comparison snapshot with more than six pathogens', () => {
    const names = [
      'Citrobacter freundii',
      'Enterococcus faecium',
      'Escherichia coli',
      'Klebsiella pneumoniae',
      'Pseudomonas aeruginosa',
      'Salmonella enterica',
      'Staphylococcus aureus',
      'Streptococcus pneumoniae',
    ]

    render(<McpWidget />)
    // The backdrop is always mounted (grid included), even before a graph arrives.
    expect(document.querySelector('canvas.graph-backdrop')).not.toBeNull()

    emitToolResult(muralToolResult(names))

    // Comparison results render force-directed like the app's compare view,
    // so every pathogen is pinned on the mural ring.
    expect(latestCanvasProps().layout).toBe('forceDirected')

    const canvas = muralCanvas()
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    // The host sizes the iframe; the backdrop must follow the container box (720x560),
    // not the jsdom window (1024x768).
    giveMuralSize(canvas, 720, 560)
    // NVL reports the settled layout: the names are placed on the map.
    hostMocks.backdropHandle?.settle()

    expect(canvas.width).toBe(720)
    expect(canvas.height).toBe(560)
    expect(muralContext.clearRect).toHaveBeenCalledWith(0, 0, 720, 560)
    expect(muralContext.stroke).toHaveBeenCalled()
    // Landmarks keep the pin map's deterministic name order.
    expect(muralContext.fillText.mock.calls.map(([text]) => text)).toEqual(
      expectedCompactMural(names),
    )
  })

  it('pins pathway results force-directed without a layout hint, like the app', () => {
    const names = ['Citrobacter freundii', 'Escherichia coli', 'Klebsiella pneumoniae']

    render(<McpWidget />)
    emitToolResult(muralToolResult(names))

    // The pathway tool sends no layout hint; the shared default keeps the
    // pathogens pinned on the force-directed ring.
    expect(latestCanvasProps().layout).toBe('forceDirected')

    const canvas = muralCanvas()
    giveMuralSize(canvas, 640, 480)
    hostMocks.backdropHandle?.settle()
    expect(muralContext.fill).toHaveBeenCalled()
    expect(muralContext.fillText.mock.calls.map(([text]) => text)).toEqual(
      expectedFieldCardMural(names),
    )
  })

  it('repaints the backdrop with the updated viewport when the graph is panned and zoomed', () => {
    const names = ['Citrobacter freundii', 'Escherichia coli', 'Klebsiella pneumoniae']

    render(<McpWidget />)
    emitToolResult(muralToolResult(names))

    const canvas = muralCanvas()
    giveMuralSize(canvas, 640, 480)
    hostMocks.backdropHandle?.settle()
    expect(muralContext.fillText).toHaveBeenCalledTimes(names.length * 4)
    muralContext.fillText.mockClear()
    muralContext.clearRect.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Pan and zoom graph' }))

    // The repaint reads the new viewport: the backdrop is cleared and every name is
    // painted again, so the widget's map canvas moves exactly with the graph.
    expect(muralContext.clearRect).toHaveBeenCalledWith(0, 0, 640, 480)
    expect(muralContext.fillText.mock.calls.map(([text]) => text)).toEqual(
      expectedFieldCardMural(names),
    )
  })
})

describe('MCP widget backdrop parity', () => {
  /** Captured `ResizeObserver` instances, so tests can simulate host-driven resizes. */
  let resizeObservers: Array<{ callback: ResizeObserverCallback; targets: Element[] }> = []
  const originalResizeObserver = globalThis.ResizeObserver
  let themeStyles: HTMLStyleElement | null = null

  beforeEach(() => {
    resizeObservers = []
    globalThis.ResizeObserver = class {
      private readonly entry: { callback: ResizeObserverCallback; targets: Element[] }
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: [] }
        resizeObservers.push(this.entry)
      }
      observe(target: Element) {
        this.entry.targets.push(target)
      }
      unobserve() {}
      disconnect() {
        this.entry.targets = []
      }
    } as unknown as typeof ResizeObserver
  })

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver
    themeStyles?.remove()
    themeStyles = null
  })

  /** Simulates the host resizing the widget iframe, which resizes the backdrop box. */
  function resizeBackdrop(canvas: HTMLCanvasElement, width: number, height: number): void {
    giveMuralSize(canvas, width, height)
    act(() => {
      for (const observer of resizeObservers) {
        if (observer.targets.includes(canvas)) {
          observer.callback([], observer as unknown as ResizeObserver)
        }
      }
    })
  }

  /** Records the stroke style active at each `stroke()` call (the grid's only stroke). */
  function recordGridStrokeStyles(): string[] {
    const styles: string[] = []
    muralContext.stroke.mockImplementation(() => {
      styles.push(muralContext.strokeStyle)
    })
    return styles
  }

  it('mounts the backdrop inside the widget canvas with the grid only when nothing is pinned', () => {
    render(<McpWidget />)
    // A snapshot without pathogens: nothing can be pinned, so only the grid paints.
    emitToolResult({
      ...initialToolResult(),
      structuredContent: {
        ...initialToolResult().structuredContent,
        graph: { nodes: [gene, mechanism], rels: expansionGraph.rels },
      },
    })

    const canvas = muralCanvas()
    // The backdrop lives inside the widget shell and the NVL container, behind the graph.
    expect(canvas.closest('.mcp-widget')).not.toBeNull()
    expect(canvas.closest('.graph-nvl-container')).not.toBeNull()

    resizeBackdrop(canvas, 720, 560)

    expect(canvas.width).toBe(720)
    expect(canvas.height).toBe(560)
    // Grid lines are painted; no pathogen is pinned, so no names.
    expect(muralContext.stroke).toHaveBeenCalled()
    expect(muralContext.fillText).not.toHaveBeenCalled()
  })

  it('mounts the backdrop with the grid and names when pathogens are pinned', () => {
    const names = ['Citrobacter freundii', 'Escherichia coli', 'Klebsiella pneumoniae']
    render(<McpWidget />)
    emitToolResult(muralToolResult(names))

    resizeBackdrop(muralCanvas(), 720, 560)
    act(() => hostMocks.backdropHandle?.settle())

    expect(muralContext.stroke).toHaveBeenCalled()
    expect(muralContext.fillText.mock.calls.map(([text]) => text)).toEqual(
      expectedFieldCardMural(names),
    )
  })

  it('repaints the backdrop at the new size when the host resizes the widget', () => {
    const names = ['Citrobacter freundii', 'Escherichia coli']
    render(<McpWidget />)
    emitToolResult(muralToolResult(names))

    const canvas = muralCanvas()
    resizeBackdrop(canvas, 720, 560)
    act(() => hostMocks.backdropHandle?.settle())
    expect(canvas.width).toBe(720)
    muralContext.clearRect.mockClear()
    muralContext.fillText.mockClear()

    // The host grows the inline iframe; the backdrop follows without a graph change.
    resizeBackdrop(canvas, 960, 640)

    expect(canvas.width).toBe(960)
    expect(canvas.height).toBe(640)
    expect(muralContext.clearRect).toHaveBeenCalledWith(0, 0, 960, 640)
    expect(muralContext.fillText.mock.calls.map(([text]) => text)).toEqual(
      expectedFieldCardMural(names),
    )
  })

  it('repaints the backdrop with the new theme colours when the host switches theme', async () => {
    // Theme tokens as the design system declares them per theme class.
    themeStyles = document.createElement('style')
    themeStyles.textContent = `
      .ndl-theme-light .graph-backdrop { --theme-color-neutral-border-weak: rgb(1, 2, 3); }
      .ndl-theme-dark .graph-backdrop { --theme-color-neutral-border-weak: rgb(4, 5, 6); }
    `
    document.head.appendChild(themeStyles)
    applyHostTheme('light')
    const gridStrokeStyles = recordGridStrokeStyles()

    render(<McpWidget />)
    emitToolResult(initialToolResult())
    const canvas = muralCanvas()
    resizeBackdrop(canvas, 720, 560)
    expect(gridStrokeStyles.at(-1)).toBe('rgb(1, 2, 3)')
    muralContext.clearRect.mockClear()
    gridStrokeStyles.length = 0

    // No resize, pan, or graph change: only the host theme flips.
    applyHostTheme('dark')
    await waitFor(() => expect(widgetTheme()).toBe('dark'))

    await waitFor(() => expect(muralContext.clearRect).toHaveBeenCalledWith(0, 0, 720, 560))
    await waitFor(() => expect(gridStrokeStyles.at(-1)).toBe('rgb(4, 5, 6)'))
  })
})

describe('MCP widget theme resolution', () => {
  let media: MatchMediaMock | null = null

  afterEach(() => {
    media?.restore()
    media = null
  })

  it('forwards an initialization-only light host context to useHostStyles', () => {
    const initialContext = { theme: 'light' as const }
    hostMocks.app.getHostContext.mockReturnValue(initialContext)

    render(<McpWidget />)

    expect(hostMocks.app.getHostContext).toHaveBeenCalled()
    expect(hostMocks.hostStyles).toHaveBeenCalledWith(hostMocks.app, initialContext)
  })

  it('follows the host theme over the system theme', async () => {
    media = installMatchMedia(true)
    applyHostTheme('light')
    render(<McpWidget />)

    expect(widgetTheme()).toBe('light')

    // Live host updates win immediately, even against the system scheme.
    applyHostTheme('dark')
    await waitFor(() => expect(widgetTheme()).toBe('dark'))
  })

  it('follows the system theme while the host has none', () => {
    media = installMatchMedia(true)
    render(<McpWidget />)

    expect(widgetTheme()).toBe('dark')
    act(() => media?.setMatches(false))
    expect(widgetTheme()).toBe('light')
  })

  it('falls back to dark when neither host nor system theme can be determined', () => {
    // jsdom without a matchMedia stub: the system scheme is unavailable.
    expect(typeof window.matchMedia).toBe('undefined')
    render(<McpWidget />)

    expect(widgetTheme()).toBe('dark')
  })
})
