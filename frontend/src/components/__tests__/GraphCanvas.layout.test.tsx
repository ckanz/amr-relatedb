// @vitest-environment jsdom
import '../../test/setupDom'

import type NVL from '@neo4j-nvl/base'
import type { LayoutOptions, Node, NvlOptions } from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps } from '@neo4j-nvl/react'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  type GraphNode,
  type GraphRel,
  type NodeLabel,
} from '../../types/amr'
import {
  makeDefaultFilters,
  makeExpansion,
  makeGraphState,
} from '../../test/componentTestUtils'
import { GraphCanvas, type GraphCanvasProps, HIERARCHICAL_NODE_LIMIT } from '../GraphCanvas'

const nvlMocks = vi.hoisted(() => ({
  fit: vi.fn(),
  getNodes: vi.fn(),
  getScale: vi.fn(),
  setZoom: vi.fn(),
  restart: vi.fn(),
  setNodePositions: vi.fn(),
  wrapper: vi.fn(),
}))

vi.mock('@neo4j-nvl/react', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')

  return {
    InteractiveNvlWrapper: forwardRef<NVL, InteractiveNvlWrapperProps>(
      function MockInteractiveNvlWrapper(props, ref) {
        useImperativeHandle(
          ref,
          () =>
            ({
              getNodes: nvlMocks.getNodes,
              fit: nvlMocks.fit,
              getScale: nvlMocks.getScale,
              setZoom: nvlMocks.setZoom,
              restart: nvlMocks.restart,
              setNodePositions: nvlMocks.setNodePositions,
            }) as unknown as NVL,
        )
        nvlMocks.wrapper(props)
        return <div data-testid="nvl-wrapper" />
      },
    ),
  }
})

function makeNode(
  id: string,
  label: NodeLabel = 'Pathogen',
  properties: Record<string, unknown> = {},
): GraphNode {
  return { id, label, properties: { name: id, ...properties } }
}

function makeNodes(count: number): GraphNode[] {
  return Array.from({ length: count }, (_, index) => makeNode(`node-${index + 1}`))
}

function makeRel(id: string, type: string, from: string, to: string): GraphRel {
  return { id, type, from, to, properties: {} }
}

function makeProps(overrides: Partial<GraphCanvasProps> = {}): GraphCanvasProps {
  return {
    filters: makeDefaultFilters(),
    isReady: true,
    graphState: makeGraphState([makeNode('node-1')]),
    expansion: makeExpansion(),
    layout: 'forceDirected',
    onLayoutChange: vi.fn(),
    displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS },
    onDisplayOptionsChange: vi.fn(),
    ...overrides,
  }
}

function renderCanvas(overrides: Partial<GraphCanvasProps> = {}) {
  return render(<GraphCanvas {...makeProps(overrides)} />)
}

function latestWrapperProps(): InteractiveNvlWrapperProps {
  const props = nvlMocks.wrapper.mock.calls.at(-1)?.[0] as InteractiveNvlWrapperProps | undefined
  if (props === undefined) {
    throw new Error('InteractiveNvlWrapper was not rendered')
  }
  return props
}

function latestNvlOptions(): NvlOptions {
  const options = latestWrapperProps().nvlOptions
  if (options === undefined) {
    throw new Error('NVL options were not supplied')
  }
  return options
}

function latestLayoutOptions(): LayoutOptions {
  const options = latestNvlOptions().layoutOptions
  if (options === undefined) {
    throw new Error('NVL layout options were not supplied')
  }
  return options
}

afterEach(cleanup)

beforeEach(() => {
  nvlMocks.fit.mockReset()
  nvlMocks.getNodes.mockReset().mockReturnValue([])
  nvlMocks.getScale.mockReset().mockReturnValue(1)
  nvlMocks.setZoom.mockReset()
  nvlMocks.restart.mockReset()
  nvlMocks.setNodePositions.mockReset()
  nvlMocks.wrapper.mockClear()
})

describe('GraphCanvas layouts', () => {
  it.each(['forceDirected', 'circular'] as const)('passes %s with empty options', (layout) => {
    renderCanvas({ layout })

    expect(latestNvlOptions()).toMatchObject({ layout, disableTelemetry: true })
    if (layout === 'forceDirected') {
      // force-directed always carries a `clustering` key (even as undefined) so NVL's
      // setLayoutOptions always routes through applyClusteringOptions
      expect(latestLayoutOptions()).toEqual({ clustering: undefined })
    } else {
      expect(latestLayoutOptions()).toEqual({})
      expect(Object.isFrozen(latestLayoutOptions())).toBe(true)
    }
  })

  it('passes hierarchical direction and bin packing', () => {
    renderCanvas({ layout: 'hierarchical' })

    expect(latestNvlOptions()).toMatchObject({
      layout: 'hierarchical',
      disableWebWorkers: true,
    })
    expect(latestLayoutOptions()).toEqual({ direction: 'right', packing: 'bin' })
  })

  it('clusters only resistance genes with non-empty families when enabled', () => {
    const nodes = [
      makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      makeNode('gene-2', 'ResistanceGene', { geneFamily: '   ' }),
      makeNode('pathogen-1', 'Pathogen', { geneFamily: 'beta-lactamase' }),
    ]

    renderCanvas({
      layout: 'hierarchical',
      graphState: makeGraphState(nodes),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, groupByGeneFamily: true },
    })

    const options = latestLayoutOptions()
    expect(options).toMatchObject({ direction: 'right', packing: 'bin' })
    const clusterBy = 'clusterBy' in options ? options.clusterBy : undefined
    expect(clusterBy).toBeDefined()
    expect(clusterBy?.('gene-1')).toBe('beta-lactamase')
    expect(clusterBy?.('gene-2')).toBeUndefined()
    expect(clusterBy?.('pathogen-1')).toBeUndefined()
    expect(clusterBy?.('missing')).toBeUndefined()
  })

  it('passes typed force-directed clustering for resistance genes when grouping is enabled', () => {
    const nodes = [
      makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      makeNode('gene-2', 'ResistanceGene', { geneFamily: '' }),
      makeNode('pathogen-1', 'Pathogen', { geneFamily: 'beta-lactamase' }),
      makeNode('drug-1', 'DrugClass', { geneFamily: 'beta-lactamase' }),
      makeNode('mech-1', 'Mechanism', { geneFamily: 'beta-lactamase' }),
    ]

    renderCanvas({
      layout: 'forceDirected',
      graphState: makeGraphState(nodes),
      displayOptions: {
        ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
        groupByGeneFamily: true,
        showMechanisms: true,
      },
    })

    expect(latestNvlOptions()).toMatchObject({ layout: 'forceDirected', disableWebWorkers: true })
    const options = latestLayoutOptions()
    const clusterBy = 'clustering' in options ? options.clustering?.clusterBy : undefined
    expect(clusterBy).toBeDefined()
    expect(clusterBy?.('gene-1')).toBe('beta-lactamase')
    for (const id of ['gene-2', 'pathogen-1', 'drug-1', 'mech-1', 'missing']) {
      expect(clusterBy?.(id)).toBeUndefined()
    }
  })

  it('keeps clusterBy identity when a display layer toggles but the genes are unchanged', () => {
    const props = makeProps({
      layout: 'forceDirected',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
        makeNode('drug-1', 'DrugClass'),
      ]),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, groupByGeneFamily: true },
    })
    const { rerender } = render(<GraphCanvas {...props} />)
    const firstLayoutOptions = latestLayoutOptions()

    rerender(
      <GraphCanvas
        {...props}
        displayOptions={{
          ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
          groupByGeneFamily: true,
          showDrugClasses: false,
        }}
      />,
    )

    expect(latestLayoutOptions()).toBe(firstLayoutOptions)
  })

  it('never clusters the circular layout', () => {
    renderCanvas({
      layout: 'circular',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      ]),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, groupByGeneFamily: true },
    })

    expect(latestLayoutOptions()).toEqual({})
  })

  describe('pathogen pinning', () => {
    const pathogens = (count: number) =>
      Array.from({ length: count }, (_, index) => makeNode(`path-${index + 1}`))
    const pinned = () =>
      latestWrapperProps().nodes.filter((node) => node.pinned === true)

    it('pins a single pathogen at the origin', () => {
      renderCanvas({ graphState: makeGraphState([...pathogens(1), makeNode('gene-1', 'ResistanceGene')]) })

      expect(pinned().map(({ id, x, y }) => ({ id, x, y }))).toEqual([
        { id: 'path-1', x: 0, y: 0 },
      ])
    })

    it('applies anchors through setNodePositions and wakes the layout', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(2)) })

      expect(nvlMocks.setNodePositions).toHaveBeenCalledWith(
        [
          { id: 'path-1', x: -360, y: 0 },
          { id: 'path-2', x: 360, y: 0 },
        ],
        true,
      )
    })

    it('releases pins explicitly when pinning is turned off', () => {
      const props = makeProps({ graphState: makeGraphState(pathogens(2)) })
      const { rerender } = render(<GraphCanvas {...props} />)
      nvlMocks.setNodePositions.mockClear()

      rerender(
        <GraphCanvas
          {...props}
          displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, pinPathogens: false }}
        />,
      )

      expect(latestWrapperProps().nodes.map((node) => node.pinned)).toEqual([false, false])
      expect(nvlMocks.setNodePositions).not.toHaveBeenCalled()
    })

    it('pins two pathogens at opposite horizontal poles', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(2)) })

      expect(pinned().map(({ id, x, y }) => ({ id, x, y }))).toEqual([
        { id: 'path-1', x: -360, y: 0 },
        { id: 'path-2', x: 360, y: 0 },
      ])
    })

    it('pins six pathogens on a ring and shows no pause notice', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(6)) })

      expect(pinned()).toHaveLength(6)
      expect(screen.queryByText(/Pinning pauses above 6/)).toBeNull()
    })

    it('pauses pinning above six pathogens and explains why', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(7)) })

      expect(pinned()).toHaveLength(0)
      expect(screen.getByText(/Pinning pauses above 6 bacteria/)).toBeDefined()
    })

    it.each(['hierarchical', 'circular'] as const)('does not pin in %s layout', (layout) => {
      renderCanvas({ layout, graphState: makeGraphState(pathogens(2)) })

      expect(pinned()).toHaveLength(0)
      expect(screen.queryByText(/Pinning pauses above 6/)).toBeNull()
    })

    it('does not pin or warn when pinning is turned off', () => {
      renderCanvas({
        graphState: makeGraphState(pathogens(7)),
        displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, pinPathogens: false },
      })

      expect(pinned()).toHaveLength(0)
      expect(screen.queryByText(/Pinning pauses above 6/)).toBeNull()
    })
  })

  it('omits clusterBy when gene-family grouping is disabled', () => {
    renderCanvas({
      layout: 'hierarchical',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      ]),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, groupByGeneFamily: false },
    })

    expect(latestLayoutOptions()).toEqual({ direction: 'right', packing: 'bin' })
    expect('clusterBy' in latestLayoutOptions()).toBe(false)
  })

  it('keeps unclustered hierarchical options stable across graph replacements', () => {
    const props = makeProps({
      layout: 'hierarchical',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      ]),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, groupByGeneFamily: false },
    })
    const { rerender } = render(<GraphCanvas {...props} />)
    const firstOptions = latestNvlOptions()
    const firstLayoutOptions = latestLayoutOptions()

    rerender(
      <GraphCanvas
        {...props}
        graphState={makeGraphState([
          makeNode('gene-2', 'ResistanceGene', { geneFamily: 'efflux' }),
          makeNode('pathogen-1', 'Pathogen'),
        ])}
      />,
    )

    expect(latestNvlOptions()).toBe(firstOptions)
    expect(latestLayoutOptions()).toBe(firstLayoutOptions)
  })

  it('keeps layout options and clusterBy stable when nodes and display options are unchanged', () => {
    const props = makeProps({
      layout: 'hierarchical',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      ]),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, groupByGeneFamily: true },
    })
    const { rerender } = render(<GraphCanvas {...props} />)
    const firstOptions = latestNvlOptions()
    const firstLayoutOptions = latestLayoutOptions()
    const firstClusterBy = 'clusterBy' in firstLayoutOptions ? firstLayoutOptions.clusterBy : null

    rerender(<GraphCanvas {...props} />)

    expect(latestNvlOptions()).toBe(firstOptions)
    expect(latestLayoutOptions()).toBe(firstLayoutOptions)
    const nextLayoutOptions = latestLayoutOptions()
    const nextClusterBy = 'clusterBy' in nextLayoutOptions ? nextLayoutOptions.clusterBy : null
    expect(nextClusterBy).toBe(firstClusterBy)
  })

  it('falls back above 250 nodes, shows the guardrail, and offers circular layout', async () => {
    const user = userEvent.setup()
    const onLayoutChange = vi.fn()
    renderCanvas({
      layout: 'hierarchical',
      graphState: makeGraphState(makeNodes(HIERARCHICAL_NODE_LIMIT + 1)),
      onLayoutChange,
    })

    expect(latestNvlOptions()).toMatchObject({ layout: 'forceDirected' })
    expect(latestLayoutOptions()).toEqual({})
    expect(screen.getByText(/Hierarchical layout is paused above 250 nodes/)).toBeDefined()
    expect(screen.getByText(/This graph has 251 nodes/)).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Switch to circular' }))
    expect(onLayoutChange).toHaveBeenCalledWith('circular')
  })

  it('does not show the guardrail at exactly 250 nodes', () => {
    renderCanvas({
      layout: 'hierarchical',
      graphState: makeGraphState(makeNodes(HIERARCHICAL_NODE_LIMIT)),
    })

    expect(latestNvlOptions()).toMatchObject({ layout: 'hierarchical' })
    expect(screen.queryByText(/Hierarchical layout is paused/)).toBeNull()
  })

  it('resets guardrail dismissal when the node count or requested layout changes', async () => {
    const user = userEvent.setup()
    const props = makeProps({
      layout: 'hierarchical',
      graphState: makeGraphState(makeNodes(HIERARCHICAL_NODE_LIMIT + 1)),
    })
    const { rerender } = render(<GraphCanvas {...props} />)

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByText(/Hierarchical layout is paused/)).toBeNull()

    const largerGraphState = makeGraphState(makeNodes(HIERARCHICAL_NODE_LIMIT + 2))
    rerender(<GraphCanvas {...props} graphState={largerGraphState} />)
    expect(screen.getByText(/Hierarchical layout is paused/)).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    rerender(<GraphCanvas {...props} graphState={largerGraphState} layout="circular" />)
    expect(screen.queryByText(/Hierarchical layout is paused/)).toBeNull()

    rerender(<GraphCanvas {...props} graphState={largerGraphState} />)
    expect(screen.getByText(/Hierarchical layout is paused/)).toBeDefined()
  })

  it('announces the empty state with context-specific guidance', () => {
    renderCanvas({
      graphState: makeGraphState([]),
      emptyStateDescription: 'Select a node once the host loads a graph.',
    })

    const status = screen.getByRole('status')
    expect(status.textContent).toContain('A world of resistance to explore')
    expect(status.textContent).toContain('Select a node once the host loads a graph.')
    expect(screen.queryByText('Graph key')).toBeNull()
  })

  it('fits all current NVL node ids when layout completes', () => {
    nvlMocks.getNodes.mockReturnValue([{ id: 'node-1' }, { id: 'node-2' }, { id: 'node-3' }])
    renderCanvas({ layout: 'circular' })

    act(() => latestWrapperProps().nvlCallbacks?.onLayoutDone?.())

    expect(nvlMocks.fit).toHaveBeenCalledWith(['node-1', 'node-2', 'node-3'])
  })

  it('does not refit when the node set is unchanged, so drags track the cursor', () => {
    nvlMocks.getNodes.mockReturnValue([{ id: 'node-1' }, { id: 'node-2' }])
    renderCanvas({ layout: 'forceDirected' })

    act(() => latestWrapperProps().nvlCallbacks?.onLayoutDone?.())
    nvlMocks.fit.mockClear()

    // A drag reheats the force layout, which fires onLayoutDone with the same nodes.
    act(() => latestWrapperProps().nvlCallbacks?.onLayoutDone?.())
    expect(nvlMocks.fit).not.toHaveBeenCalled()

    // A real graph change (e.g. expansion) fits again.
    nvlMocks.getNodes.mockReturnValue([{ id: 'node-1' }, { id: 'node-2' }, { id: 'node-3' }])
    act(() => latestWrapperProps().nvlCallbacks?.onLayoutDone?.())
    expect(nvlMocks.fit).toHaveBeenCalledWith(['node-1', 'node-2', 'node-3'])
  })

  it('reports layout item selection without changing the graph', async () => {
    const user = userEvent.setup()
    const onLayoutChange = vi.fn()
    const graphState = makeGraphState([makeNode('node-1')])
    renderCanvas({ graphState, onLayoutChange })

    await user.click(screen.getByRole('button', { name: 'Circular' }))

    expect(onLayoutChange).toHaveBeenCalledWith('circular')
    expect(graphState.replace).not.toHaveBeenCalled()
    expect(graphState.merge).not.toHaveBeenCalled()
  })

  it.each([
    { scenario: 'the graph is empty', isReady: true, nodeCount: 0 },
    { scenario: 'the canvas is not ready', isReady: false, nodeCount: 1 },
  ])('disables every canvas control when $scenario', ({ isReady, nodeCount }) => {
    renderCanvas({ isReady, graphState: makeGraphState(makeNodes(nodeCount)) })

    const controlNames = [
      'Force-directed',
      'Hierarchical',
      'Circular',
      'Fit graph to view',
      'Zoom in',
      'Zoom out',
      'Clear canvas',
    ]
    for (const name of controlNames) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it('wires node click, canvas click, and node double-click to graph actions', () => {
    const graphState = makeGraphState([makeNode('node-1')])
    const expansion = makeExpansion()
    renderCanvas({ graphState, expansion })

    const callbacks = latestWrapperProps().mouseEventCallbacks
    expect(callbacks).toMatchObject({ onPan: true, onDrag: true, onHover: true })
    expect(typeof callbacks?.onZoomAndPan).toBe('function')
    const onNodeClick = callbacks?.onNodeClick
    const onCanvasClick = callbacks?.onCanvasClick
    const onNodeDoubleClick = callbacks?.onNodeDoubleClick
    if (
      typeof onNodeClick !== 'function' ||
      typeof onCanvasClick !== 'function' ||
      typeof onNodeDoubleClick !== 'function'
    ) {
      throw new Error('Expected mouse callbacks to be functions')
    }

    const node = { id: 'node-1' } as Node
    onNodeClick(node, undefined as never, new MouseEvent('click'))
    expect(graphState.setSelectedNodeId).toHaveBeenCalledWith('node-1')

    onCanvasClick(new MouseEvent('click'))
    expect(graphState.setSelectedNodeId).toHaveBeenCalledWith(null)

    onNodeDoubleClick(node, undefined as never, new MouseEvent('dblclick'))
    expect(expansion.expand).toHaveBeenCalledWith('node-1')
  })

  it('marks only the selected node in the NVL node input', () => {
    renderCanvas({
      graphState: makeGraphState([makeNode('node-1'), makeNode('node-2')], {
        selectedNodeId: 'node-2',
      }),
    })

    expect(latestWrapperProps().nodes.map((node) => ({ id: node.id, selected: node.selected }))).toEqual([
      { id: 'node-1', selected: false },
      { id: 'node-2', selected: true },
    ])
  })

  it('renders HARBORS, CONFERS_RESISTANCE_TO, and USES_MECHANISM in one NVL canvas', () => {
    const relationships = new Map<string, GraphRel>([
      ['harbors-1', makeRel('harbors-1', 'HARBORS', 'pathogen-1', 'gene-1')],
      ['confers-1', makeRel('confers-1', 'CONFERS_RESISTANCE_TO', 'gene-1', 'drug-1')],
      ['mechanism-1', makeRel('mechanism-1', 'USES_MECHANISM', 'gene-1', 'mechanism-1')],
    ])

    renderCanvas({
      graphState: makeGraphState(
        [
          makeNode('pathogen-1'),
          makeNode('gene-1', 'ResistanceGene'),
          makeNode('drug-1', 'DrugClass'),
          makeNode('mechanism-1', 'Mechanism'),
        ],
        { relationships },
      ),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showMechanisms: true },
    })

    expect(screen.getAllByTestId('nvl-wrapper')).toHaveLength(1)
    expect(latestWrapperProps().rels?.map((rel) => rel.type)).toEqual([
      'HARBORS',
      'CONFERS_RESISTANCE_TO',
      'USES_MECHANISM',
    ])
  })

  it('keeps the memoized NVL options stable across unrelated re-renders', () => {
    const props = makeProps({ layout: 'forceDirected' })
    const { rerender } = render(<GraphCanvas {...props} />)
    const firstOptions = latestNvlOptions()

    rerender(<GraphCanvas {...props} isReady={false} />)

    expect(latestNvlOptions()).toBe(firstOptions)
  })

  it('fits the current graph node ids from the toolbar', async () => {
    const user = userEvent.setup()
    renderCanvas({ graphState: makeGraphState([makeNode('node-1'), makeNode('node-2')]) })

    await user.click(screen.getByRole('button', { name: 'Fit graph to view' }))

    expect(nvlMocks.fit).toHaveBeenCalledWith(['node-1', 'node-2'])
  })

  it('zooms relative to the current NVL scale', async () => {
    const user = userEvent.setup()
    nvlMocks.getScale.mockReturnValueOnce(2).mockReturnValueOnce(4)
    renderCanvas()

    await user.click(screen.getByRole('button', { name: 'Zoom in' }))
    await user.click(screen.getByRole('button', { name: 'Zoom out' }))

    expect(nvlMocks.setZoom).toHaveBeenNthCalledWith(1, 2.4)
    expect(nvlMocks.setZoom).toHaveBeenNthCalledWith(2, 4 / 1.2)
  })

  it('invalidates expansion, clears the graph, and resets rendering errors', async () => {
    const user = userEvent.setup()
    const graphState = makeGraphState([makeNode('node-1')])
    const expansion = makeExpansion()
    renderCanvas({ graphState, expansion })

    act(() => latestWrapperProps().onInitializationError?.(new Error('Renderer unavailable')))
    expect(screen.getByText('Graph rendering failed: Renderer unavailable')).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Clear canvas' }))

    expect(expansion.invalidate).toHaveBeenCalledOnce()
    expect(graphState.clear).toHaveBeenCalledOnce()
    expect(screen.queryByText(/Graph rendering failed/)).toBeNull()
  })

  it('shows expansion failures and dismisses them through the notice action', async () => {
    const user = userEvent.setup()
    const dismissError = vi.fn()
    renderCanvas({
      expansion: makeExpansion({ error: 'Neighborhood request failed', dismissError }),
    })

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(
      'Expanding neighbors failed: Neighborhood request failed',
    )

    await user.click(within(alert).getByRole('button', { name: 'Close' }))

    expect(dismissError).toHaveBeenCalledOnce()
  })

  it('shows truncation notices and dismisses them through the notice action', async () => {
    const user = userEvent.setup()
    const dismissTruncationNotice = vi.fn()
    renderCanvas({
      expansion: makeExpansion({
        truncationNotice: 'Only the first 50 relationships were added.',
        dismissTruncationNotice,
      }),
    })

    expect(screen.getByText('Only the first 50 relationships were added.')).toBeDefined()
    await user.click(screen.getByRole('button', { name: 'Close' }))

    expect(dismissTruncationNotice).toHaveBeenCalledOnce()
  })

  it('uses WebGL at default zoom and switches large graphs to canvas above 1x without resetting positions', () => {
    renderCanvas({ graphState: makeGraphState(makeNodes(1001)) })

    // A large graph at zoom <= 1x uses the WebGL renderer for performance.
    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })

    const onZoomAndPan = latestWrapperProps().mouseEventCallbacks?.onZoomAndPan
    if (typeof onZoomAndPan !== 'function') {
      throw new Error('Expected onZoomAndPan to be a callback')
    }

    // Zooming beyond 1x switches to canvas so captions stay visible.
    act(() => onZoomAndPan(2, 0, 0, new WheelEvent('wheel')))
    expect(latestNvlOptions()).toMatchObject({ renderer: 'canvas' })
    expect(screen.queryByText(/Large-graph mode hides labels/)).toBeNull()

    // Zooming back to 1x returns to WebGL; node positions are retained, not reset.
    act(() => onZoomAndPan(1, 0, 0, new WheelEvent('wheel')))
    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })
    expect(nvlMocks.restart).not.toHaveBeenCalled()

    // Zooming below 1x keeps WebGL.
    act(() => onZoomAndPan(0.5, 0, 0, new WheelEvent('wheel')))
    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })
    expect(nvlMocks.restart).not.toHaveBeenCalled()
  })

  it('keeps small graphs on the canvas renderer even when zoomed in', () => {
    renderCanvas({ graphState: makeGraphState(makeNodes(10)) })

    const onZoomAndPan = latestWrapperProps().mouseEventCallbacks?.onZoomAndPan
    if (typeof onZoomAndPan !== 'function') {
      throw new Error('Expected onZoomAndPan to be a callback')
    }

    act(() => onZoomAndPan(2, 0, 0, new WheelEvent('wheel')))

    expect(latestNvlOptions()).toMatchObject({ renderer: 'canvas' })
    expect(screen.queryByText(/Large-graph mode hides labels/)).toBeNull()
  })

  it('restarts on canvas with retained positions when the WebGL context is lost', () => {
    renderCanvas({ graphState: makeGraphState(makeNodes(1001)) })

    const onZoomAndPan = latestWrapperProps().mouseEventCallbacks?.onZoomAndPan
    if (typeof onZoomAndPan !== 'function') {
      throw new Error('Expected onZoomAndPan to be a callback')
    }
    act(() => onZoomAndPan(0.5, 0, 0, new WheelEvent('wheel')))
    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })

    act(() =>
      latestWrapperProps()
        .nvlCallbacks?.onWebGLContextLost?.(
          new Event('webglcontextlost') as WebGLContextEvent,
        ),
    )

    expect(nvlMocks.restart).toHaveBeenCalledWith({ renderer: 'canvas' }, true)
  })
})
