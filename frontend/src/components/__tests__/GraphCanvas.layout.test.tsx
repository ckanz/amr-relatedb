// @vitest-environment jsdom
import '../../test/setupDom'

import type NVL from '@neo4j-nvl/base'
import type { LayoutOptions, NvlOptions } from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps } from '@neo4j-nvl/react'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  DEFAULT_QUERY_FILTERS,
  type GraphNode,
  type NodeLabel,
} from '../../types/amr'
import { GraphCanvas, type GraphCanvasProps, HIERARCHICAL_NODE_LIMIT } from '../GraphCanvas'

const nvlMocks = vi.hoisted(() => ({
  fit: vi.fn(),
  getNodes: vi.fn(),
  getScale: vi.fn(),
  setZoom: vi.fn(),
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

function makeGraphState(nodes: GraphNode[]): GraphCanvasProps['graphState'] {
  return {
    nodes: new Map(nodes.map((node) => [node.id, node])),
    relationships: new Map(),
    selectedNodeId: null,
    replace: vi.fn(),
    merge: vi.fn(),
    clear: vi.fn(),
    setSelectedNodeId: vi.fn(),
  }
}

function makeExpansion(): GraphCanvasProps['expansion'] {
  return {
    expand: vi.fn(),
    invalidate: vi.fn(),
    expandingIds: new Set(),
    error: null,
    truncationNotice: null,
    dismissError: vi.fn(),
    dismissTruncationNotice: vi.fn(),
  }
}

function makeProps(overrides: Partial<GraphCanvasProps> = {}): GraphCanvasProps {
  return {
    filters: DEFAULT_QUERY_FILTERS,
    isReady: true,
    graphState: makeGraphState([makeNode('node-1')]),
    expansion: makeExpansion(),
    layout: 'forceDirected',
    onLayoutChange: vi.fn(),
    displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS },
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
  nvlMocks.wrapper.mockClear()
})

describe('GraphCanvas layouts', () => {
  it.each(['forceDirected', 'circular'] as const)('passes %s with empty options', (layout) => {
    renderCanvas({ layout })

    expect(latestNvlOptions()).toMatchObject({ layout, disableTelemetry: true })
    expect(latestLayoutOptions()).toEqual({})
    expect(Object.isFrozen(latestLayoutOptions())).toBe(true)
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
      displayOptions: { groupByGeneFamily: true },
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

  it('omits clusterBy when gene-family grouping is disabled', () => {
    renderCanvas({
      layout: 'hierarchical',
      graphState: makeGraphState([
        makeNode('gene-1', 'ResistanceGene', { geneFamily: 'beta-lactamase' }),
      ]),
      displayOptions: { groupByGeneFamily: false },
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
      displayOptions: { groupByGeneFamily: false },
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
      displayOptions: { groupByGeneFamily: true },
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

  it('fits all current NVL node ids when layout completes', () => {
    nvlMocks.getNodes.mockReturnValue([{ id: 'node-1' }, { id: 'node-2' }, { id: 'node-3' }])
    renderCanvas({ layout: 'circular' })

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

  it('disables every layout item when the graph is empty', () => {
    renderCanvas({ graphState: makeGraphState([]) })

    for (const name of ['Force-directed', 'Hierarchical', 'Circular']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true)
    }
  })
})
