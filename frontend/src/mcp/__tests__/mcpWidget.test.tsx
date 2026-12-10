// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App, UseAppOptions } from '@modelcontextprotocol/ext-apps/react'
import type { GraphCanvasProps } from '../../components/GraphCanvas'
import type { InspectorLoaders, NodeDetails, PrevalenceBreakdown } from '../../types/inspector'
import { DEFAULT_GRAPH_DISPLAY_OPTIONS, type GraphData, type GraphNode } from '../../types/amr'
import { makeDefaultFilters } from '../../test/componentTestUtils'
import { GraphKey } from '../../components/graph/GraphKey'
import { GraphBackdrop } from '../../components/graph/GraphBackdrop'
import { computePathogenPinMap } from '../../graph/pathogenAnchors'
import {
  BACKDROP_LABEL_GAP_PX,
  BACKDROP_NODE_WORLD_RADIUS,
  backdropFitFontSizePx,
  collectBackdropLandmarks,
} from '../../graph/pathogenBackdrop'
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
  /** Live viewport snapshot the mocked canvas reports to the mural (NVL pan/zoom). */
  viewport: { zoom: 1, panX: 0, panY: 0 },
  /** Latest mural handle, used to simulate NVL repaint events. */
  backdropHandle: null as { repaint: () => void } | null,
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
    // Mirror the real canvas: pinned pathogens become mural landmarks painted
    // behind the NVL container, using the production anchor and landmark code.
    const pinMap = computePathogenPinMap(
      Array.from(props.graphState.nodes.values()),
      props.layout === 'forceDirected',
    )
    const landmarks = collectBackdropLandmarks(props.graphState.nodes, pinMap)
    return (
      <div data-testid="graph-canvas">
        <div className="graph-nvl-container">
          {landmarks.length > 0 && (
            <GraphBackdrop
              ref={(handle: { repaint: () => void } | null) => {
                hostMocks.backdropHandle = handle
              }}
              landmarks={landmarks}
              getViewport={() => ({ ...hostMocks.viewport })}
            />
          )}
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

const fakeMuralContext = () => ({
  clearRect: vi.fn(),
  setTransform: vi.fn(),
  fillText: vi.fn(),
  font: '',
  textAlign: '',
  textBaseline: '',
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
      nodeDetails: {},
      prevalence: {},
      truncated: false,
      elapsedMs: 5,
    },
  }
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
  hostMocks.viewport = { zoom: 1, panX: 0, panY: 0 }
  hostMocks.backdropHandle = null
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
  cleanup()
})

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

    const mechanisms = screen.getByRole('button', { name: /Mechanism/ })
    expect(mechanisms.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(mechanisms)
    fireEvent.click(screen.getByRole('button', { name: 'Use circular layout' }))

    expect(
      screen.getByRole('button', { name: /Mechanism/ }).getAttribute('aria-pressed'),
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

  it('renders the pathogen mural for a comparison snapshot with more than six pathogens', () => {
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
    expect(document.querySelector('canvas.graph-backdrop')).toBeNull()

    emitToolResult(muralToolResult(names))

    const canvas = muralCanvas()
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    // The host sizes the iframe; the mural must follow the container box (720x560),
    // not the jsdom window (1024x768).
    giveMuralSize(canvas, 720, 560)
    hostMocks.backdropHandle?.repaint()

    expect(canvas.width).toBe(720)
    expect(canvas.height).toBe(560)
    expect(muralContext.clearRect).toHaveBeenCalledWith(0, 0, 720, 560)
    // Landmarks keep the pin map's deterministic name order.
    expect(muralContext.fillText.mock.calls.map(([text]) => text)).toEqual([
      'Citrobacter freundii',
      'Enterococcus faecium',
      'Escherichia coli',
      'Klebsiella pneumoniae',
      'Pseudomonas aeruginosa',
      'Salmonella enterica',
      'Staphylococcus aureus',
      'Streptococcus pneumoniae',
    ])
  })

  it('repaints the mural with the updated viewport when the graph is panned and zoomed', () => {
    const names = ['Citrobacter freundii', 'Escherichia coli', 'Klebsiella pneumoniae']

    render(<McpWidget />)
    emitToolResult(muralToolResult(names))

    const canvas = muralCanvas()
    giveMuralSize(canvas, 640, 480)
    hostMocks.backdropHandle?.repaint()

    // Three pathogens sit on a 380-unit ring starting at the top. The mural font fits
    // the angular sector between neighbours, so names shrink below the 64px world font.
    const ring = names.map((name, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / names.length
      return {
        id: `ring-${index}`,
        name,
        x: 380 * Math.cos(angle),
        y: 380 * Math.sin(angle),
      }
    })
    const fontAtZoom = (zoom: number) =>
      backdropFitFontSizePx(ring, {
        zoom,
        panX: 0,
        panY: 0,
        width: 640,
        height: 480,
        devicePixelRatio: 1,
      })

    // At zoom 1 the first landmark (0, -380) is centered horizontally and offset
    // outward by the gap, the node radius, and half the fitted font.
    const initial = muralContext.fillText.mock.calls.find(
      ([text]) => text === 'Citrobacter freundii',
    ) as [string, number, number]
    expect(initial[1]).toBeCloseTo(320)
    const offsetAtZoom = (zoom: number) =>
      BACKDROP_LABEL_GAP_PX + BACKDROP_NODE_WORLD_RADIUS * zoom + fontAtZoom(zoom) / 2
    expect(initial[2]).toBeCloseTo(-380 + 240 - offsetAtZoom(1))
    muralContext.fillText.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Pan and zoom graph' }))

    expect(muralContext.fillText.mock.calls.map(([text]) => text)).toEqual(names)
    // After the transform (zoom 1.5, pan (100, 60)) the same landmark lands at
    // x = (0 - 100) * 1.5 + 320 = 170 and y = (-380 - 60) * 1.5 + 240 - offset, the
    // offset growing with the fitted font at the new zoom. The ring's trigonometry
    // introduces sub-pixel noise, so compare with tolerance.
    const citrobacter = muralContext.fillText.mock.calls.find(
      ([text]) => text === 'Citrobacter freundii',
    ) as [string, number, number]
    expect(citrobacter[1]).toBeCloseTo(170)
    expect(citrobacter[2]).toBeCloseTo((-380 - 60) * 1.5 + 240 - offsetAtZoom(1.5))
  })
})
