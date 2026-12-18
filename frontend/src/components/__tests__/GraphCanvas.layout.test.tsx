// @vitest-environment jsdom
import '../../test/setupDom'

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type NVL from '@neo4j-nvl/base'
import type { LayoutOptions, Node, NvlOptions } from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps } from '@neo4j-nvl/react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo, useState } from 'react'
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
import { paintedLines } from '../../test/paintedText'
import { GraphCanvas, type GraphCanvasProps } from '../GraphCanvas'

const nvlMocks = vi.hoisted(() => ({
  fit: vi.fn(),
  getNodes: vi.fn(),
  getNodePositions: vi.fn(),
  getScale: vi.fn(),
  getPan: vi.fn(),
  setZoom: vi.fn(),
  setZoomAndPan: vi.fn(),
  restart: vi.fn(),
  setNodePositions: vi.fn(),
  wrapper: vi.fn(),
}))

vi.mock('@neo4j-nvl/react', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')

  return {
    StaticPictureWrapper: vi.fn(() => null),
    InteractiveNvlWrapper: forwardRef<NVL, InteractiveNvlWrapperProps>(
      function MockInteractiveNvlWrapper(props, ref) {
        useImperativeHandle(
          ref,
          () =>
            ({
              getNodes: nvlMocks.getNodes,
              getNodePositions: nvlMocks.getNodePositions,
              fit: nvlMocks.fit,
              getScale: nvlMocks.getScale,
              getPan: nvlMocks.getPan,
              setZoom: nvlMocks.setZoom,
              setZoomAndPan: nvlMocks.setZoomAndPan,
              restart: nvlMocks.restart,
              setNodePositions: (nodes: Node[], updateLayout?: boolean) => {
                // The real wrapper no-ops until its deferred minimap container is ready.
                if (props.nvlOptions?.minimapContainer != null) {
                  nvlMocks.setNodePositions(nodes, updateLayout)
                }
              },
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

function makeRel(
  id: string,
  type: string,
  from: string,
  to: string,
  properties: Record<string, unknown> = {},
): GraphRel {
  return { id, type, from, to, properties }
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
    theme: 'dark',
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
  nvlMocks.getNodePositions.mockReset().mockReturnValue([])
  nvlMocks.getScale.mockReset().mockReturnValue(1)
  nvlMocks.getPan.mockReset().mockReturnValue({ x: 0, y: 0 })
  nvlMocks.setZoom.mockReset()
  nvlMocks.setZoomAndPan.mockReset()
  nvlMocks.restart.mockReset()
  nvlMocks.setNodePositions.mockReset()
  nvlMocks.wrapper.mockClear()
})

describe('GraphCanvas layouts', () => {
  it.each(['forceDirected', 'circular'] as const)('passes %s with empty options', (layout) => {
    renderCanvas({ layout })

    expect(latestNvlOptions()).toMatchObject({ layout, disableTelemetry: true })
    expect(latestLayoutOptions()).toEqual({})
    expect(Object.isFrozen(latestLayoutOptions())).toBe(true)
  })

  it('passes a mounted minimap container to NVL', () => {
    const { container } = renderCanvas()

    const minimap = container.querySelector('.graph-minimap')
    expect(minimap).not.toBeNull()
    expect(latestNvlOptions().minimapContainer).toBe(minimap)
  })

  it('uses translucent glass backgrounds for the graph key and minimap', () => {
    const canvasCss = readFileSync(resolve(process.cwd(), 'src/styles/canvas.css'), 'utf8')

    for (const selector of ['graph-key', 'graph-minimap']) {
      expect(canvasCss).toMatch(new RegExp(`\\.${selector}\\s*\\{[^}]*color-mix`))
      expect(canvasCss).toMatch(new RegExp(`\\.${selector}\\s*\\{[^}]*backdrop-filter`))
    }
  })

  it('passes hierarchical direction down and bin packing', () => {
    renderCanvas({ layout: 'hierarchical' })

    expect(latestNvlOptions()).toMatchObject({
      layout: 'hierarchical',
      disableWebWorkers: true,
    })
    expect(latestLayoutOptions()).toEqual({ direction: 'down', packing: 'bin' })
  })

  it('keeps hierarchical layout for graphs larger than the old node cap', () => {
    renderCanvas({ layout: 'hierarchical', graphState: makeGraphState(makeNodes(500)) })

    expect(latestNvlOptions()).toMatchObject({ layout: 'hierarchical' })
    expect(latestLayoutOptions()).toEqual({ direction: 'down', packing: 'bin' })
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

    it('applies anchors after deferred minimap initialization and wakes the layout', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(2)) })

      expect(nvlMocks.setNodePositions).toHaveBeenCalledWith(
        [
          { id: 'path-1', x: -380, y: 0, pinned: true },
          { id: 'path-2', x: 380, y: 0, pinned: true },
        ],
        true,
      )
    })

    it('releases pins explicitly when the layout stops being force-directed', () => {
      const props = makeProps({ graphState: makeGraphState(pathogens(2)) })
      const { rerender } = render(<GraphCanvas {...props} />)
      nvlMocks.setNodePositions.mockClear()

      rerender(<GraphCanvas {...props} layout="hierarchical" />)

      expect(latestWrapperProps().nodes.map((node) => node.pinned)).toEqual([false, false])
      expect(nvlMocks.setNodePositions).not.toHaveBeenCalled()
    })

    it('pins two pathogens at opposite horizontal poles', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(2)) })

      expect(pinned().map(({ id, x, y }) => ({ id, x, y }))).toEqual([
        { id: 'path-1', x: -380, y: 0 },
        { id: 'path-2', x: 380, y: 0 },
      ])
    })

    it('pins six pathogens on a ring and shows no pause notice', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(6)) })

      expect(pinned()).toHaveLength(6)
      expect(screen.queryByText(/Pinning pauses/)).toBeNull()
    })

    it('pins every pathogen above six with no cap and no pause notice', () => {
      renderCanvas({ graphState: makeGraphState(pathogens(12)) })

      expect(pinned()).toHaveLength(12)
      expect(screen.queryByText(/Pinning pauses/)).toBeNull()
    })

    it.each(['hierarchical', 'circular'] as const)('does not pin in %s layout', (layout) => {
      renderCanvas({ layout, graphState: makeGraphState(pathogens(2)) })

      expect(pinned()).toHaveLength(0)
      expect(screen.queryByText(/Pinning pauses/)).toBeNull()
    })

    it('keeps pinning on when other display options are toggled off', () => {
      renderCanvas({
        graphState: makeGraphState(pathogens(2)),
        displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showDrugClasses: false },
      })

      expect(pinned()).toHaveLength(2)
    })

    it('keeps pinned anchors fixed when layer toggles change the visible node count', () => {
      const genes = Array.from({ length: 20 }, (_, index) =>
        makeNode(`gene-${index + 1}`, 'ResistanceGene'),
      )
      const props = makeProps({ graphState: makeGraphState([...pathogens(2), ...genes]) })
      const { rerender } = render(<GraphCanvas {...props} />)
      const before = pinned().map(({ id, x, y }) => ({ id, x, y }))
      const offset = 100 * Math.sqrt(22)
      expect(before[0]?.id).toBe('path-1')
      expect(before[0]?.x).toBeCloseTo(-offset)
      expect(before[1]?.x).toBeCloseTo(offset)
      nvlMocks.setNodePositions.mockClear()

      rerender(
        <GraphCanvas
          {...props}
          displayOptions={{
            ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
            showResistanceGenes: false,
            showHarbors: false,
          }}
        />,
      )

      expect(pinned().map(({ id, x, y }) => ({ id, x, y }))).toEqual(before)
      expect(nvlMocks.setNodePositions).toHaveBeenCalledWith(
        before.map((position) => ({ ...position, pinned: true })),
        true,
      )
    })

    const backdrop = (): HTMLCanvasElement | null =>
      document.querySelector('canvas.graph-backdrop')

    it('mounts the layered backdrop behind the canvas for pinned pathogens', () => {
      const { container } = renderCanvas({ graphState: makeGraphState(pathogens(3)) })

      const mural = backdrop()
      expect(mural).not.toBeNull()
      expect(mural?.getAttribute('aria-hidden')).toBe('true')
      // The backdrop sits behind the NVL canvas, inside the shared container.
      expect(container.querySelector('.graph-nvl-container')?.contains(mural)).toBe(true)
    })

    it('keeps the backdrop mounted without pinned pathogens or in other layouts', () => {
      const { rerender } = render(
        <GraphCanvas {...makeProps({ graphState: makeGraphState(pathogens(3)) })} />,
      )
      expect(backdrop()).not.toBeNull()

      rerender(
        <GraphCanvas
          {...makeProps({ layout: 'hierarchical', graphState: makeGraphState(pathogens(3)) })}
        />,
      )
      expect(backdrop()).not.toBeNull()

      rerender(
        <GraphCanvas
          {...makeProps({ graphState: makeGraphState([makeNode('gene-1', 'ResistanceGene')]) })}
        />,
      )
      expect(backdrop()).not.toBeNull()
    })
  })

  it('keeps hierarchical options stable across graph replacements', () => {
    const props = makeProps({
      layout: 'hierarchical',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      ]),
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

  it('keeps layout options stable when nodes and display options are unchanged', () => {
    const props = makeProps({
      layout: 'hierarchical',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      ]),
    })
    const { rerender } = render(<GraphCanvas {...props} />)
    const firstOptions = latestNvlOptions()
    const firstLayoutOptions = latestLayoutOptions()

    rerender(<GraphCanvas {...props} />)

    expect(latestNvlOptions()).toBe(firstOptions)
    expect(latestLayoutOptions()).toBe(firstLayoutOptions)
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

  it('does not refit when the node set is unchanged, so layout restarts keep the viewport', () => {
    nvlMocks.getNodes.mockReturnValue([{ id: 'node-1' }, { id: 'node-2' }])
    renderCanvas({ layout: 'forceDirected' })

    act(() => latestWrapperProps().nvlCallbacks?.onLayoutDone?.())
    nvlMocks.fit.mockClear()

    // Re-applying the pathogen pins (e.g. after switching back to the force-directed
    // layout) restarts the layout with the same nodes.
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

  it('wires node click, canvas click, pan, and zoom but not drag or double-click', () => {
    const graphState = makeGraphState([makeNode('node-1')])
    const expansion = makeExpansion()
    renderCanvas({ graphState, expansion })

    const callbacks = latestWrapperProps().mouseEventCallbacks
    expect(callbacks?.onPan).toBeTypeOf('function')
    expect(callbacks?.onHover).toBeTypeOf('function')
    expect(callbacks?.onZoomAndPan).toBeTypeOf('function')
    // Node dragging and double-click expansion are removed: no callback may be wired,
    // so the wrapper never creates NVL's DragNodeInteraction or double-click handler.
    // Any of onDrag/onDragStart/onDragEnd would instantiate the drag interaction.
    expect(callbacks?.onDrag).toBeUndefined()
    expect(callbacks?.onDragStart).toBeUndefined()
    expect(callbacks?.onDragEnd).toBeUndefined()
    expect(callbacks?.onNodeDoubleClick).toBeUndefined()

    const onNodeClick = callbacks?.onNodeClick
    const onCanvasClick = callbacks?.onCanvasClick
    if (typeof onNodeClick !== 'function' || typeof onCanvasClick !== 'function') {
      throw new Error('Expected mouse callbacks to be functions')
    }

    const node = { id: 'node-1' } as Node
    onNodeClick(node, undefined as never, new MouseEvent('click'))
    expect(graphState.setSelectedNodeId).toHaveBeenCalledWith('node-1')

    onCanvasClick(new MouseEvent('click'))
    expect(graphState.setSelectedNodeId).toHaveBeenCalledWith(null)
    expect(expansion.expand).not.toHaveBeenCalled()
  })

  it('leaves the graph and expansion untouched when a node is double-clicked', () => {
    const graphState = makeGraphState([makeNode('node-1')])
    const expansion = makeExpansion()
    renderCanvas({ graphState, expansion })

    // No onNodeDoubleClick callback exists, so a double-click reaches nothing: the
    // graph is neither merged nor replaced and the node is not expanded.
    fireEvent.doubleClick(screen.getByTestId('nvl-wrapper'))

    expect(expansion.expand).not.toHaveBeenCalled()
    expect(graphState.merge).not.toHaveBeenCalled()
    expect(graphState.replace).not.toHaveBeenCalled()
    expect(graphState.setSelectedNodeId).not.toHaveBeenCalled()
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
      displayOptions: {
        ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
        showMechanisms: true,
        showUsesMechanism: true,
      },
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

  it('zooms relative to the current NVL scale without zooming in past level 1.2', async () => {
    const user = userEvent.setup()
    nvlMocks.getScale.mockReturnValue(0.9)
    renderCanvas()
    expect(latestNvlOptions().maxZoom).toBe(1.2)

    await user.click(screen.getByRole('button', { name: 'Zoom in' }))
    nvlMocks.getScale.mockReturnValue(1.2)
    await user.click(screen.getByRole('button', { name: 'Zoom in' }))
    nvlMocks.getScale.mockReturnValue(4)
    await user.click(screen.getByRole('button', { name: 'Zoom out' }))

    expect(nvlMocks.setZoom).toHaveBeenNthCalledWith(1, 0.9 * 1.2)
    expect(nvlMocks.setZoom).toHaveBeenNthCalledWith(2, 1.2)
    expect(nvlMocks.setZoom).toHaveBeenNthCalledWith(3, 4 / 1.2)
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

  it('uses the WebGL renderer at every zoom level', async () => {
    const user = userEvent.setup()
    renderCanvas({ graphState: makeGraphState(makeNodes(1001)) })

    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })

    // Zooming in and out (below and above 1x) never switches the renderer.
    await user.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })
    await user.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })
    await user.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(latestNvlOptions()).toMatchObject({ renderer: 'webgl' })
    expect(nvlMocks.restart).not.toHaveBeenCalled()
    expect(screen.queryByText(/Large-graph mode hides labels/)).toBeNull()
  })

  it('uses a white minimap viewport outline in dark mode and restarts it on theme flip', () => {
    const { rerender } = renderCanvas({ theme: 'dark' })
    expect(latestNvlOptions().styling?.overlayLineColor).toBe('#FFFFFF')
    expect(nvlMocks.restart).not.toHaveBeenCalled()

    rerender(<GraphCanvas {...makeProps({ theme: 'light' })} />)

    expect(latestNvlOptions().styling?.overlayLineColor).toBe('#1A1B1D')
    expect(nvlMocks.restart).toHaveBeenCalledWith(
      { styling: { overlayLineColor: '#1A1B1D' } },
      true,
    )
  })

  it('restarts on WebGL with retained positions when the WebGL context is lost', () => {
    renderCanvas({ graphState: makeGraphState(makeNodes(1001)) })

    act(() =>
      latestWrapperProps()
        .nvlCallbacks?.onWebGLContextLost?.(
          new Event('webglcontextlost') as WebGLContextEvent,
        ),
    )

    expect(nvlMocks.restart).toHaveBeenCalledWith({ renderer: 'webgl' }, true)
  })

  it('unmounts the NVL wrapper when the canvas is cleared so no ghost graph remains', async () => {
    const user = userEvent.setup()

    // A stateful harness so `clear()` really empties the graph, as the real
    // graph state store does.
    function ClearableCanvas() {
      const [nodeCount, setNodeCount] = useState(2)
      const graphState = useMemo(
        () =>
          makeGraphState(nodeCount > 0 ? makeNodes(nodeCount) : [], {
            clear: () => setNodeCount(0),
          }),
        [nodeCount],
      )
      return <GraphCanvas {...makeProps({ graphState })} />
    }

    render(<ClearableCanvas />)

    expect(screen.getByTestId('nvl-wrapper')).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Clear canvas' }))

    expect(screen.queryByTestId('nvl-wrapper')).toBeNull()
  })

  it('unmounts the NVL wrapper when layers hide every node', () => {
    renderCanvas({
      graphState: makeGraphState([makeNode('drug-1', 'DrugClass')]),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showDrugClasses: false },
    })

    // The graph still holds a node, but nothing is visible; the WebGL canvas
    // must be unmounted so it cannot show stale content underneath notices.
    expect(screen.queryByTestId('nvl-wrapper')).toBeNull()
  })

  it('shows a filtered-out state instead of a blank canvas when layers hide every node', () => {
    renderCanvas({
      graphState: makeGraphState([makeNode('drug-1', 'DrugClass')]),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showDrugClasses: false },
    })

    const status = screen.getByRole('status')
    expect(status.textContent).toContain('No nodes match the current layers or filters')
    expect(status.textContent).toContain('Re-enable a layer')
    // The truly-empty state must stay reserved for an empty graph.
    expect(status.textContent).not.toContain('A world of resistance to explore')
    expect(screen.queryByTestId('nvl-wrapper')).toBeNull()
  })

  it('keeps the filtered-out state when plasmid-only prunes every node', () => {
    renderCanvas({
      graphState: makeGraphState(
        [makeNode('gene-1', 'ResistanceGene')],
        {
          relationships: new Map([
            ['harbors-1', makeRel('harbors-1', 'HARBORS', 'pathogen-1', 'gene-1')],
          ]),
        },
      ),
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, plasmidOnly: true },
    })

    // The HARBORS edge is not plasmid-borne, so the gene is pruned with it and
    // nothing remains visible even though the graph still holds a node.
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('No nodes match the current layers or filters')
    expect(screen.queryByTestId('nvl-wrapper')).toBeNull()
  })
})

describe('GraphCanvas backdrop wiring', () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext
  const context = {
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
  }

  beforeEach(() => {
    context.clearRect.mockClear()
    context.setTransform.mockClear()
    context.stroke.mockClear()
    context.strokeText.mockClear()
    context.fill.mockClear()
    context.fillText.mockClear()
    // jsdom cannot produce a 2D context; substitute a recording fake for this suite.
    HTMLCanvasElement.prototype.getContext = ((contextId: unknown) =>
      contextId === '2d'
        ? (context as unknown as CanvasRenderingContext2D)
        : null) as typeof originalGetContext
  })

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext
  })

  function backdropCanvas(): HTMLCanvasElement {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.graph-backdrop')
    if (canvas === null) {
      throw new Error('The backdrop canvas was not rendered')
    }

    return canvas
  }

  function giveCanvasSize(width: number, height: number): void {
    const canvas = backdropCanvas()
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => width })
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => height })
  }

  const pinnedGraph = () =>
    makeGraphState([makeNode('p1'), makeNode('p2'), makeNode('g1', 'ResistanceGene')])
  const pinnedPositions = [
    { id: 'p1', x: -300, y: 0, size: 38 },
    { id: 'p2', x: 300, y: 0, size: 38 },
    { id: 'g1', x: 0, y: -200, size: 16 },
  ]

  const singlePinnedGraph = () => makeGraphState([makeNode('p1')])
  const singlePinnedPositions = [{ id: 'p1', x: 0, y: 0, size: 38 }]

  /** Invokes one NVL mouse callback as the wrapper would on a real interaction. */
  function interact(name: 'onPan' | 'onZoomAndPan', ...args: unknown[]): void {
    const callbacks = latestWrapperProps().mouseEventCallbacks as
      | Record<string, ((...callbackArgs: unknown[]) => void) | boolean | undefined>
      | undefined
    const callback = callbacks?.[name]
    if (typeof callback !== 'function') {
      throw new Error(`${name} callback was not wired`)
    }

    act(() => callback(...args))
  }

  /** Fires the NVL transition-done callback, which repaints from the committed viewport. */
  function viewportTransitionDone(): void {
    const callback = latestWrapperProps().nvlCallbacks?.onZoomTransitionDone
    if (typeof callback !== 'function') {
      throw new Error('onZoomTransitionDone callback was not wired')
    }

    act(() => callback())
  }

  /** Fires the NVL layout-computing callback; `false` means the layout has settled. */
  function layoutComputing(isComputing: boolean): void {
    const callback = latestWrapperProps().nvlCallbacks?.onLayoutComputing
    if (typeof callback !== 'function') {
      throw new Error('onLayoutComputing callback was not wired')
    }

    act(() => callback(isComputing))
  }

  /**
   * Fake rAF whose frames only run when flushed, so "one paint per animation frame"
   * can be asserted deterministically (the repaint scheduler reads the global rAF).
   */
  const rafHandles = new Map<number, () => void>()
  let rafNextHandle = 0
  const flushFrame = (): void => {
    const callbacks = [...rafHandles.values()]
    rafHandles.clear()
    for (const callback of callbacks) {
      callback()
    }
  }
  const pendingFrames = (): number => rafHandles.size

  /**
   * The layout settles (placing the names) and pending frames run. The placement is
   * dated far in the past so the names are already fully faded in.
   */
  function settleLayout(): void {
    const now = vi.spyOn(performance, 'now').mockReturnValue(-1e9)
    layoutComputing(false)
    now.mockRestore()
    for (let frame = 0; frame < 5 && pendingFrames() > 0; frame += 1) {
      flushFrame()
    }
  }

  const paintedName = (name: string): { x: number; y: number } => {
    const call = (context.fillText.mock.calls as unknown as Array<[string, number, number]>)
      .filter(([text]) => text === name)
      .at(-1)
    if (call === undefined) {
      throw new Error(`The name "${name}" was not painted`)
    }
    return { x: call[1], y: call[2] }
  }

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      rafNextHandle += 1
      rafHandles.set(rafNextHandle, callback)
      return rafNextHandle
    })
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
      rafHandles.delete(handle)
    })
    rafHandles.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('paints the grid on mount but places names only once the layout settles', () => {
    nvlMocks.getNodePositions.mockReturnValue(pinnedPositions)
    renderCanvas({ graphState: pinnedGraph() })
    giveCanvasSize(800, 600)

    interact('onPan', { x: 0, y: 0 })
    flushFrame()
    expect(context.stroke).toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()

    settleLayout()
    expect(context.fillText.mock.calls.map(([name]) => name)).toEqual(['p1', 'p2'])
  })

  it('invalidates settled names when a layer toggle adds a visible node', () => {
    const graphState = makeGraphState([makeNode('p1'), makeNode('g1', 'ResistanceGene')])
    const props = makeProps({
      graphState,
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showResistanceGenes: false },
    })
    nvlMocks.getNodePositions.mockReturnValue(singlePinnedPositions)
    const { rerender } = render(<GraphCanvas {...props} />)
    giveCanvasSize(800, 600)
    settleLayout()
    expect(paintedName('p1')).toBeDefined()

    context.fillText.mockClear()
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: 0, y: 0, size: 38 },
      { id: 'g1', x: 100, y: 0, size: 16 },
    ])
    rerender(
      <GraphCanvas
        {...props}
        displayOptions={{ ...props.displayOptions, showResistanceGenes: true }}
      />,
    )
    flushFrame()
    expect(context.fillText).not.toHaveBeenCalled()

    settleLayout()
    expect(paintedName('p1')).toBeDefined()
  })

  it('invalidates settled names when visible relationship endpoints change', () => {
    const graphState = makeGraphState([makeNode('p1'), makeNode('g1', 'ResistanceGene')], {
      relationships: new Map([['harbors-1', makeRel('harbors-1', 'HARBORS', 'p1', 'g1')]]),
    })
    const props = makeProps({
      graphState,
      displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showHarbors: false },
    })
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: 0, y: 0, size: 38 },
      { id: 'g1', x: 100, y: 0, size: 16 },
    ])
    const { rerender } = render(<GraphCanvas {...props} />)
    giveCanvasSize(800, 600)
    settleLayout()
    expect(paintedName('p1')).toBeDefined()

    context.fillText.mockClear()
    rerender(
      <GraphCanvas
        {...props}
        displayOptions={{ ...props.displayOptions, showHarbors: true }}
      />,
    )
    flushFrame()
    expect(context.fillText).not.toHaveBeenCalled()

    settleLayout()
    expect(paintedName('p1')).toBeDefined()
  })

  it('derives compact landmark subtitles from visible relationships and active filters', () => {
    const graphState = makeGraphState(
      [
        makeNode('p1', 'Pathogen', {
          isPriority: true,
          geneCount: 2,
          drugClassCount: 1,
          plasmidGeneCount: 1,
        }),
        makeNode('g1', 'ResistanceGene', { shortName: 'KPC-2' }),
        makeNode('d1', 'DrugClass'),
      ],
      {
        relationships: new Map([
          ['h1', makeRel('h1', 'HARBORS', 'p1', 'g1', {
            perfectPct: 11.5,
            perfectPlasmidPct: 5,
            strictVariantPct: 20,
            strictVariantPlasmidPct: 0,
          })],
          ['c1', makeRel('c1', 'CONFERS_RESISTANCE_TO', 'g1', 'd1')],
        ]),
      },
    )
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: 0, y: 0, size: 38 },
      { id: 'g1', x: 100, y: 0, size: 16 },
      { id: 'd1', x: 200, y: 0, size: 24 },
    ])
    const props = makeProps({
      graphState,
      filters: makeDefaultFilters({ priorityOnly: false, minPrevalence: 0 }),
    })
    const { rerender } = render(<GraphCanvas {...props} />)
    giveCanvasSize(800, 600)
    settleLayout()

    const initialTexts = paintedLines(context.fillText.mock.calls)
    expect(context.fill).not.toHaveBeenCalled()
    expect(initialTexts).toContain('WHO Priority · 1/2 genes · 1 drug class · 100% plasmid')

    context.fillText.mockClear()
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: 0, y: 0, size: 38 },
      { id: 'g1', x: 100, y: 0, size: 16 },
    ])
    rerender(
      <GraphCanvas
        {...props}
        filters={{ ...props.filters, includeStrictVariants: true }}
        displayOptions={{ ...props.displayOptions, showDrugClasses: false }}
      />,
    )
    settleLayout()

    const updatedTexts = paintedLines(context.fillText.mock.calls)
    expect(context.fill).not.toHaveBeenCalled()
    expect(updatedTexts).toContain('WHO Priority · 1/2 genes · 0/1 drug classes · 0% plasmid')
  })

  it('repaints the backdrop through the NVL pan and zoom callbacks', () => {
    nvlMocks.getNodePositions.mockReturnValue(pinnedPositions)
    renderCanvas({ graphState: pinnedGraph() })
    giveCanvasSize(800, 600)
    settleLayout()
    context.fillText.mockClear()

    interact('onPan', { x: 0, y: 0 })
    flushFrame()
    expect(context.fillText.mock.calls.map(([name]) => name)).toEqual(['p1', 'p2'])

    context.fillText.mockClear()
    interact('onZoomAndPan', 1, 0, 0)
    flushFrame()
    expect(context.fillText).toHaveBeenCalledTimes(2)
  })

  it('coalesces several repaint triggers within one frame into a single paint', () => {
    nvlMocks.getNodePositions.mockReturnValue(singlePinnedPositions)
    renderCanvas({ graphState: singlePinnedGraph() })
    giveCanvasSize(800, 600)
    settleLayout()
    context.clearRect.mockClear()

    // A wheel notch and a drag in the same frame: the most recent explicit viewport
    // (the pan) is painted, and only once.
    interact('onZoomAndPan', 2, 100, 50)
    interact('onPan', { x: 5, y: 5 })
    expect(pendingFrames()).toBe(1)
    flushFrame()

    expect(context.clearRect).toHaveBeenCalledTimes(1)
    // NVL still reports the previous viewport; the paint used the reported pan.
    expect(paintedName('p1').x).toBeCloseTo((0 - 5) * 1 + 400)
    expect(pendingFrames()).toBe(0)
  })

  it('paints the viewport reported by the callback instead of NVL pending state', () => {
    nvlMocks.getNodePositions.mockReturnValue(singlePinnedPositions)
    renderCanvas({ graphState: singlePinnedGraph() })
    giveCanvasSize(800, 600)
    // NVL applies setZoomAndPan on its next animation frame, so getScale/getPan still
    // return the previous viewport inside the callback.
    nvlMocks.getScale.mockReturnValue(1)
    nvlMocks.getPan.mockReturnValue({ x: 0, y: 0 })
    settleLayout()

    interact('onZoomAndPan', 1.2, 100, 50)
    flushFrame()

    // The name sits centred under the pathogen at the origin, so at 1.2x zoom with
    // panX = 100 it projects to x = (0 - 100) * 1.2 + 400 = 280.
    expect(paintedName('p1').x).toBeCloseTo(280)
  })

  it('clamps callback zoom to level 1.2 so the backdrop does not jitter at the limit', () => {
    nvlMocks.getNodePositions.mockReturnValue(singlePinnedPositions)
    renderCanvas({ graphState: singlePinnedGraph() })
    giveCanvasSize(800, 600)
    nvlMocks.getScale.mockReturnValue(1.2)
    nvlMocks.getPan.mockReturnValue({ x: 0, y: 0 })
    settleLayout()
    const before = paintedName('p1')
    const font = context.font

    interact('onZoomAndPan', 1.5, 0, 0)
    flushFrame()

    expect(nvlMocks.setZoomAndPan).toHaveBeenCalledWith(1.2, 0, 0)
    expect(paintedName('p1')).toEqual(before)
    expect(context.font).toBe(font)
  })

  it('uses the callback pan together with the current NVL scale', () => {
    nvlMocks.getNodePositions.mockReturnValue(singlePinnedPositions)
    renderCanvas({ graphState: singlePinnedGraph() })
    giveCanvasSize(800, 600)
    nvlMocks.getScale.mockReturnValue(2)
    nvlMocks.getPan.mockReturnValue({ x: 0, y: 0 })
    settleLayout()

    interact('onPan', { x: 100, y: 50 })
    flushFrame()

    expect(paintedName('p1').x).toBeCloseTo(200)
  })

  it('skips painting until NVL exposes a pan and zoom', () => {
    renderCanvas({ graphState: pinnedGraph() })
    giveCanvasSize(800, 600)
    nvlMocks.getPan.mockReturnValue(null)
    flushFrame()
    context.clearRect.mockClear()

    // NVL hands out its ref before the controller has a pan; a repaint must not throw.
    expect(() => viewportTransitionDone()).not.toThrow()
    flushFrame()
    expect(context.clearRect).not.toHaveBeenCalled()

    nvlMocks.getScale.mockReturnValue(undefined)
    nvlMocks.getPan.mockReturnValue({ x: 0, y: 0 })
    expect(() => viewportTransitionDone()).not.toThrow()
    flushFrame()
    expect(context.clearRect).not.toHaveBeenCalled()

    nvlMocks.getScale.mockReturnValue(1)
    viewportTransitionDone()
    flushFrame()
    expect(context.clearRect).toHaveBeenCalledTimes(1)
  })

  it.each(['Fit graph to view', 'Zoom in', 'Zoom out'])(
    'follows the %s viewport animation frame by frame until it ends',
    async (buttonName) => {
      const user = userEvent.setup()
      renderCanvas({ graphState: pinnedGraph() })
      giveCanvasSize(800, 600)
      flushFrame()
      context.clearRect.mockClear()

      await user.click(screen.getByRole('button', { name: buttonName }))

      // The zoom-transition loop paints once per animation frame while active.
      flushFrame()
      expect(context.clearRect).toHaveBeenCalledTimes(1)
      flushFrame()
      expect(context.clearRect).toHaveBeenCalledTimes(2)
      expect(pendingFrames()).toBe(1)

      // The transition ends: the loop stops after one confirming repaint.
      viewportTransitionDone()
      flushFrame()
      expect(context.clearRect).toHaveBeenCalledTimes(3)
      expect(pendingFrames()).toBe(0)
      flushFrame()
      flushFrame()
      expect(context.clearRect).toHaveBeenCalledTimes(3)
    },
  )

  it('stops following a toolbar zoom animation through the timeout fallback', () => {
    // Fake only the timeout APIs so the manual rAF stub keeps driving frames.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    renderCanvas({ graphState: pinnedGraph() })
    giveCanvasSize(800, 600)
    flushFrame()
    context.clearRect.mockClear()

    // `onZoomTransitionDone` never fires; the fallback timer must end the loop.
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    flushFrame()
    expect(context.clearRect).toHaveBeenCalledTimes(1)

    act(() => vi.advanceTimersByTime(1000))
    flushFrame()
    // The fallback stopped the loop after one confirming repaint.
    expect(context.clearRect).toHaveBeenCalledTimes(2)
    expect(pendingFrames()).toBe(0)
    flushFrame()
    expect(context.clearRect).toHaveBeenCalledTimes(2)
  })

  it('does not repaint while the layout computes: the backdrop never follows nodes', () => {
    renderCanvas({ graphState: pinnedGraph() })
    giveCanvasSize(800, 600)
    flushFrame()
    context.clearRect.mockClear()

    layoutComputing(true)
    flushFrame()

    expect(context.clearRect).not.toHaveBeenCalled()
    expect(pendingFrames()).toBe(0)
  })

  it('cancels pending repaint frames when the canvas unmounts', () => {
    const { unmount } = renderCanvas({ graphState: pinnedGraph() })
    giveCanvasSize(800, 600)
    flushFrame()
    context.clearRect.mockClear()

    interact('onPan', { x: 5, y: 5 })
    expect(pendingFrames()).toBe(1)
    unmount()

    // The pending frame was disposed with the canvas: flushing it paints nothing.
    flushFrame()
    expect(context.clearRect).not.toHaveBeenCalled()
    expect(pendingFrames()).toBe(0)
  })

  it('places names from the settled node positions so cluster neighbours never cover them', () => {
    // A pathogen with a gene one hop away, parked directly below the pathogen node.
    const graphState = makeGraphState([makeNode('p1'), makeNode('g1', 'ResistanceGene')], {
      relationships: new Map([['harbors-1', makeRel('harbors-1', 'HARBORS', 'p1', 'g1')]]),
    })
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: 0, y: 0, size: 38 },
      { id: 'g1', x: 0, y: 89, size: 16 },
    ])
    renderCanvas({ graphState })
    giveCanvasSize(800, 600)

    settleLayout()

    const { x, y } = paintedName('p1')
    // The gene projects to screen (400, 389); the label box must not cover it.
    const width = 2 * 64 * 0.55
    const halfHeight = (64 * 1.15) / 2
    const insideBox =
      x - width / 2 < 400 + 16 && 400 - 16 < x + width / 2 && y - halfHeight < 389 + 16 && 389 - 16 < y + halfHeight
    expect(insideBox).toBe(false)
  })

  it('keeps names where they are when the layout reruns for the same map', () => {
    nvlMocks.getNodePositions.mockReturnValue(pinnedPositions)
    renderCanvas({ graphState: pinnedGraph() })
    giveCanvasSize(800, 600)
    settleLayout()
    const before = paintedName('p2')

    // A layout reheat with unchanged visible topology lets nodes drift; the map is unchanged.
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: -300, y: 0, size: 38 },
      { id: 'p2', x: 600, y: 400, size: 38 },
    ])
    layoutComputing(true)
    settleLayout()
    interact('onPan', { x: 0, y: 0 })
    flushFrame()

    expect(paintedName('p2')).toEqual(before)
  })

  it('re-places names once the layout settles after expanding a node', () => {
    const graphState = makeGraphState([makeNode('p1'), makeNode('g1', 'ResistanceGene')], {
      relationships: new Map([['harbors-1', makeRel('harbors-1', 'HARBORS', 'p1', 'g1')]]),
    })
    const props = makeProps({ graphState })
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: 0, y: 0, size: 38 },
      { id: 'g1', x: 0, y: -89, size: 16 },
    ])
    const { rerender } = render(<GraphCanvas {...props} />)
    giveCanvasSize(800, 600)
    settleLayout()
    const before = paintedName('p1')

    // Expansion: a second gene joins the graph and the layout parks it on the label.
    const expandedState = makeGraphState(
      [makeNode('p1'), makeNode('g1', 'ResistanceGene'), makeNode('g2', 'ResistanceGene')],
      {
        relationships: new Map([
          ['harbors-1', makeRel('harbors-1', 'HARBORS', 'p1', 'g1')],
          ['harbors-2', makeRel('harbors-2', 'HARBORS', 'p1', 'g2')],
        ]),
      },
    )
    nvlMocks.getNodePositions.mockReturnValue([
      { id: 'p1', x: 0, y: 0, size: 38 },
      { id: 'g1', x: 0, y: -89, size: 16 },
      { id: 'g2', x: before.x - 400, y: before.y - 300, size: 16 },
    ])
    rerender(<GraphCanvas {...props} graphState={expandedState} />)
    context.fillText.mockClear()
    flushFrame()
    // A new map: its names stay hidden while the layout is still running.
    expect(context.fillText).not.toHaveBeenCalled()

    settleLayout()
    const after = paintedName('p1')
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(20)
  })
})
