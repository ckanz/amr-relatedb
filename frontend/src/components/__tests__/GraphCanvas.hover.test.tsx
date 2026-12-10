// @vitest-environment jsdom
import '../../test/setupDom'

import type NVL from '@neo4j-nvl/base'
import type { HitTargets, Node, Relationship } from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps, StaticPictureWrapperProps } from '@neo4j-nvl/react'
import { StaticPictureWrapper } from '@neo4j-nvl/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useMemo, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_GRAPH_DISPLAY_OPTIONS, type GraphNode, type GraphRel, type NodeLabel } from '../../types/amr'
import { makeDefaultFilters, makeExpansion, makeGraphState } from '../../test/componentTestUtils'
import { GraphCanvas, type GraphCanvasProps } from '../GraphCanvas'

const nvlMocks = vi.hoisted(() => ({
  setNodePositions: vi.fn(),
  wrapper: vi.fn(),
}))

vi.mock('@neo4j-nvl/react', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')

  return {
    StaticPictureWrapper: vi.fn(() => <div data-testid="node-hover-preview" />),
    InteractiveNvlWrapper: forwardRef<NVL, InteractiveNvlWrapperProps>(
      function MockInteractiveNvlWrapper(props, ref) {
        useImperativeHandle(
          ref,
          () =>
            ({
              setNodePositions: nvlMocks.setNodePositions,
              getNodePositions: () => [],
              getScale: () => 1,
              getPan: () => ({ x: 0, y: 0 }),
            }) as unknown as NVL,
        )
        nvlMocks.wrapper(props)
        return <div data-testid="nvl-wrapper" />
      },
    ),
  }
})

const NO_HITS: HitTargets = { nodes: [], relationships: [], clusters: [] }

function makeNode(id: string, label: NodeLabel = 'Pathogen'): GraphNode {
  return { id, label, properties: { name: id } }
}

function makeRel(id: string, type: string, from: string, to: string, properties: Record<string, unknown> = {}): GraphRel {
  return { id, type, from, to, properties }
}

const GENE = makeNode('gene-1', 'ResistanceGene')

function hoverGraph() {
  return makeGraphState(hoverNodes(), { relationships: hoverRelationships() })
}

function makeProps(overrides: Partial<GraphCanvasProps> = {}): GraphCanvasProps {
  return {
    filters: makeDefaultFilters(),
    isReady: true,
    graphState: hoverGraph(),
    expansion: makeExpansion(),
    layout: 'forceDirected',
    onLayoutChange: vi.fn(),
    displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS },
    onDisplayOptionsChange: vi.fn(),
    ...overrides,
  }
}

function mouseEvent(clientX = 0, clientY = 0): MouseEvent {
  return new MouseEvent('pointermove', { clientX, clientY })
}

/** Simulates an NVL hover report: a node element, a relationship, or nothing under the pointer. */
function hover(element: Node | Relationship | undefined, clientX = 50, clientY = 60) {
  const callbacks = nvlMocks.wrapper.mock.calls.at(-1)?.[0]?.mouseEventCallbacks as
    | InteractiveNvlWrapperProps['mouseEventCallbacks']
    | undefined
  const onHover = callbacks?.onHover
  if (typeof onHover !== 'function') {
    throw new Error('onHover callback was not wired')
  }

  act(() => {
    onHover(element, NO_HITS, mouseEvent(clientX, clientY))
  })
}

function fireCallback(name: 'onCanvasClick' | 'onPan' | 'onZoomAndPan', event: MouseEvent) {
  const callbacks = nvlMocks.wrapper.mock.calls.at(-1)?.[0]?.mouseEventCallbacks as
    | InteractiveNvlWrapperProps['mouseEventCallbacks']
    | undefined
  const callback = callbacks?.[name]
  if (typeof callback !== 'function') {
    throw new Error(`${name} callback was not wired`)
  }

  const invoke = callback as unknown as (...args: unknown[]) => void
  act(() => {
    if (name === 'onCanvasClick') {
      invoke(event)
    } else if (name === 'onPan') {
      invoke({ x: 1, y: 2 }, event)
    } else {
      invoke(1.2, 0, 0, event)
    }
  })
}

function latestPreviewProps(): StaticPictureWrapperProps {
  const props = vi.mocked(StaticPictureWrapper).mock.calls.at(-1)?.[0]
  if (props === undefined) {
    throw new Error('StaticPictureWrapper was not mounted')
  }
  return props
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

function nodeElement(id: string): Node {
  return { id } as Node
}

beforeEach(() => {
  vi.useFakeTimers()
  nvlMocks.wrapper.mockClear()
  vi.mocked(StaticPictureWrapper).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('GraphCanvas node hover tooltip debounce', () => {
  it('mounts zero NVL previews while the pointer dwells on a node under 250ms', () => {
    render(<GraphCanvas {...makeProps()} />)

    hover(nodeElement('gene-1'), 50, 60)
    advance(249)

    expect(vi.mocked(StaticPictureWrapper)).not.toHaveBeenCalled()
    expect(screen.queryByRole('tooltip')).toBeNull()

    // Leaving the node cancels the timer; the sweep can never mount NVL.
    hover(undefined, 80, 90)
    advance(250)

    expect(vi.mocked(StaticPictureWrapper)).not.toHaveBeenCalled()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('renders the 1-hop neighborhood and connection counts after 250ms', () => {
    render(<GraphCanvas {...makeProps()} />)

    hover(nodeElement('gene-1'), 50, 60)
    advance(250)

    const tooltip = screen.getByRole('tooltip')
    expect(tooltip.className).toContain('node-hover-tooltip')
    expect(tooltip.style.left).toBe('66px')
    expect(tooltip.style.top).toBe('76px')
    expect(screen.getByText('gene-1')).toBeDefined()
    expect(screen.getByText('2 direct connections')).toBeDefined()
    expect(screen.getByText('1 pathogen · 1 drug class')).toBeDefined()
    expect(
      screen.getByText('Prevalence (perfect-match): 40.0% avg · 1 plasmid-borne'),
    ).toBeDefined()

    expect(vi.mocked(StaticPictureWrapper)).toHaveBeenCalledTimes(1)
    const preview = latestPreviewProps()
    expect(preview.nodes.map((node) => node.id)).toEqual(['gene-1', 'pathogen-1', 'drug-1'])
    expect(preview.rels.map((rel) => rel.id)).toEqual(['harbors-1', 'confers-1'])
    expect(preview.nvlOptions).toMatchObject({
      layout: 'forceDirected',
      renderer: 'webgl',
      disableWebWorkers: true,
      disableTelemetry: true,
    })
  })

  it('hides the tooltip immediately when the pointer leaves the node', () => {
    render(<GraphCanvas {...makeProps()} />)

    hover(nodeElement('gene-1'))
    advance(250)
    expect(screen.getByRole('tooltip')).toBeDefined()

    hover(undefined)

    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(screen.queryByTestId('node-hover-preview')).toBeNull()
    expect(vi.mocked(StaticPictureWrapper)).toHaveBeenCalledTimes(1)
  })

  it('treats hovering a relationship like leaving the node', () => {
    render(<GraphCanvas {...makeProps()} />)

    hover(nodeElement('gene-1'))
    advance(250)
    expect(screen.getByRole('tooltip')).toBeDefined()

    hover({ id: 'harbors-1', from: 'pathogen-1', to: 'gene-1' } as Relationship)

    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('restarts the dwell when the pointer sweeps onto a different node', () => {
    render(<GraphCanvas {...makeProps()} />)

    hover(nodeElement('pathogen-1'))
    advance(100)
    hover(nodeElement('gene-1'))
    // 250ms after the sweep started, but only 150ms on the second node.
    advance(150)
    expect(screen.queryByRole('tooltip')).toBeNull()

    advance(100)
    expect(screen.getByRole('tooltip')).toBeDefined()
    expect(screen.getByText('gene-1')).toBeDefined()
    expect(screen.queryByText('pathogen-1')).toBeNull()
  })

  it('cancels a pending tooltip when panning, zooming, or clicking the canvas', () => {
    for (const name of ['onPan', 'onZoomAndPan', 'onCanvasClick'] as const) {
      cleanup()
      nvlMocks.wrapper.mockClear()
      vi.mocked(StaticPictureWrapper).mockClear()
      render(<GraphCanvas {...makeProps()} />)

      hover(nodeElement('gene-1'))
      fireCallback(name, new MouseEvent(name === 'onZoomAndPan' ? 'wheel' : 'mousedown'))
      advance(250)

      expect(vi.mocked(StaticPictureWrapper)).not.toHaveBeenCalled()
      expect(screen.queryByRole('tooltip')).toBeNull()
    }
  })

  it('hides an open tooltip immediately when panning, zooming, or clicking the canvas', () => {
    for (const name of ['onPan', 'onZoomAndPan', 'onCanvasClick'] as const) {
      cleanup()
      nvlMocks.wrapper.mockClear()
      vi.mocked(StaticPictureWrapper).mockClear()
      render(<GraphCanvas {...makeProps()} />)

      hover(nodeElement('gene-1'))
      advance(250)
      expect(screen.getByRole('tooltip')).toBeDefined()

      fireCallback(name, new MouseEvent(name === 'onZoomAndPan' ? 'wheel' : 'mousedown'))

      expect(screen.queryByRole('tooltip')).toBeNull()
    }
  })

  it('hides the tooltip immediately when the graph is cleared', () => {
    function ClearableCanvas() {
      const [cleared, setCleared] = useState(false)
      const graphState = useMemo(
        () =>
          cleared
            ? makeGraphState([])
            : makeGraphState(hoverNodes(), {
                relationships: hoverRelationships(),
                clear: () => setCleared(true),
              }),
        [cleared],
      )
      return <GraphCanvas {...makeProps({ graphState })} />
    }

    render(<ClearableCanvas />)
    hover(nodeElement('gene-1'))
    advance(250)
    expect(screen.getByRole('tooltip')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Clear canvas' }))

    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(vi.mocked(StaticPictureWrapper)).toHaveBeenCalledTimes(1)
  })

  it('drops the tooltip when the hovered node leaves the visible graph', () => {
    const props = makeProps()
    const { rerender } = render(<GraphCanvas {...props} />)

    hover(nodeElement('drug-1'))
    advance(250)
    expect(screen.getByRole('tooltip')).toBeDefined()

    rerender(
      <GraphCanvas
        {...props}
        displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showDrugClasses: false }}
      />,
    )

    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

function hoverNodes(): GraphNode[] {
  return [makeNode('pathogen-1'), GENE, makeNode('drug-1', 'DrugClass')]
}

function hoverRelationships(): Map<string, GraphRel> {
  return new Map<string, GraphRel>([
    ['harbors-1', makeRel('harbors-1', 'HARBORS', 'pathogen-1', 'gene-1', { perfectPct: 40, perfectPlasmidPct: 10 })],
    ['confers-1', makeRel('confers-1', 'CONFERS_RESISTANCE_TO', 'gene-1', 'drug-1')],
  ])
}

describe('GraphCanvas protected nodes', () => {
  function visibleNodeIds(): string[] {
    const props = nvlMocks.wrapper.mock.calls.at(-1)?.[0] as
      | InteractiveNvlWrapperProps
      | undefined
    return (props?.nodes ?? []).map((node) => String(node.id))
  }

  it('keeps protected nodes visible when their layer is toggled off', () => {
    render(
      <GraphCanvas
        {...makeProps()}
        displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showDrugClasses: false }}
        protectedNodeIds={['drug-1']}
      />,
    )

    // The DrugClass layer is off, but the server-protected drug class stays.
    expect(visibleNodeIds()).toContain('drug-1')
    expect(visibleNodeIds()).toContain('pathogen-1')
  })

  it('hides unprotected nodes when their layer is toggled off', () => {
    render(
      <GraphCanvas
        {...makeProps()}
        displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showDrugClasses: false }}
      />,
    )

    expect(visibleNodeIds()).not.toContain('drug-1')
    expect(visibleNodeIds()).toContain('pathogen-1')
  })
})
