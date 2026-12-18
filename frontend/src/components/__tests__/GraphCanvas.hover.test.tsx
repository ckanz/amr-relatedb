// @vitest-environment jsdom
import '../../test/setupDom'

import type NVL from '@neo4j-nvl/base'
import type { HitTargets, Node, Relationship } from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps } from '@neo4j-nvl/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useMemo, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_GRAPH_DISPLAY_OPTIONS, type GraphNode, type GraphRel, type NodeLabel } from '../../types/amr'
import { makeDefaultFilters, makeExpansion, makeGraphState } from '../../test/componentTestUtils'
import { GraphCanvas, type GraphCanvasProps } from '../GraphCanvas'
import {
  HOVER_DIM_ANIMATION_MAX_ELEMENTS,
  HOVER_DIM_TRANSITION_MS,
} from '../../hooks/useHoverDimTransition'

const nvlMocks = vi.hoisted(() => ({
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
    theme: 'dark',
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

function latestWrapperProps(): InteractiveNvlWrapperProps {
  const props = nvlMocks.wrapper.mock.calls.at(-1)?.[0] as InteractiveNvlWrapperProps | undefined
  if (props === undefined) {
    throw new Error('InteractiveNvlWrapper was not rendered')
  }
  return props
}

function latestNodesById(): Map<string, Node> {
  return new Map(latestWrapperProps().nodes.map((node) => [node.id, node]))
}

function latestRelationshipsById(): Map<string, Relationship> {
  return new Map(latestWrapperProps().rels.map((rel) => [rel.id, rel]))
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
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('GraphCanvas node hover tooltip debounce', () => {
  it('does not mount a tooltip while the pointer dwells on a node under 250ms', () => {
    render(<GraphCanvas {...makeProps()} />)

    hover(nodeElement('gene-1'), 50, 60)
    advance(249)

    expect(screen.queryByRole('tooltip')).toBeNull()

    // Leaving the node cancels the timer; the sweep can never mount a tooltip.
    hover(undefined, 80, 90)
    advance(250)

    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('renders a text-only connection summary after 250ms', () => {
    const { container } = render(<GraphCanvas {...makeProps()} />)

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
    expect(container.querySelector('.node-hover-tooltip-preview')).toBeNull()
  })

  it('hides the tooltip immediately when the pointer leaves the node', () => {
    render(<GraphCanvas {...makeProps()} />)

    hover(nodeElement('gene-1'))
    advance(250)
    expect(screen.getByRole('tooltip')).toBeDefined()

    hover(undefined)

    expect(screen.queryByRole('tooltip')).toBeNull()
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
      render(<GraphCanvas {...makeProps()} />)

      hover(nodeElement('gene-1'))
      fireCallback(name, new MouseEvent(name === 'onZoomAndPan' ? 'wheel' : 'mousedown'))
      advance(250)

      expect(screen.queryByRole('tooltip')).toBeNull()
    }
  })

  it('hides an open tooltip immediately when panning, zooming, or clicking the canvas', () => {
    for (const name of ['onPan', 'onZoomAndPan', 'onCanvasClick'] as const) {
      cleanup()
      nvlMocks.wrapper.mockClear()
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

describe('GraphCanvas hover neighborhood highlighting', () => {
  it('eases unrelated nodes down to the dim opacity and back when hover ends', () => {
    const nodes = [
      makeNode('pathogen-1'),
      makeNode('gene-1', 'ResistanceGene'),
      makeNode('drug-1', 'DrugClass'),
      makeNode('mechanism-1', 'Mechanism'),
      makeNode('gene-2', 'ResistanceGene'),
      makeNode('drug-2', 'DrugClass'),
    ]
    const relationships = new Map<string, GraphRel>([
      ['harbors-1', makeRel('harbors-1', 'HARBORS', 'pathogen-1', 'gene-1')],
      ['confers-1', makeRel('confers-1', 'CONFERS_RESISTANCE_TO', 'gene-1', 'drug-1')],
      // Different label, two hops away: remains fully visible.
      ['uses-1', makeRel('uses-1', 'USES_MECHANISM', 'drug-1', 'mechanism-1')],
      // Same label as the hovered gene, two hops away: dimmed.
      ['harbors-2', makeRel('harbors-2', 'HARBORS', 'pathogen-1', 'gene-2')],
      // Three hops away: dimmed.
      ['confers-2', makeRel('confers-2', 'CONFERS_RESISTANCE_TO', 'gene-2', 'drug-2')],
    ])
    const graphState = makeGraphState(nodes, { relationships })
    render(
      <GraphCanvas
        {...makeProps({
          graphState,
          displayOptions: {
            ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
            showMechanisms: true,
            showUsesMechanism: true,
          },
        })}
      />,
    )

    hover(nodeElement('gene-1'))

    // Part-way through the fade, unrelated nodes are translucent but not yet fully dimmed.
    advance(HOVER_DIM_TRANSITION_MS / 3)
    const midAlpha = Number(latestNodesById().get('gene-2')?.color?.match(/, ([\d.]+)\)$/)?.[1])
    expect(midAlpha).toBeGreaterThan(0.3)
    expect(midAlpha).toBeLessThan(1)

    advance(HOVER_DIM_TRANSITION_MS)
    const highlighted = latestNodesById()
    expect(highlighted.get('gene-1')?.color).toBe('#FB8C00')
    expect(highlighted.get('pathogen-1')?.color).toBe('#E53935')
    expect(highlighted.get('drug-1')?.color).toBe('#1E88E5')
    expect(highlighted.get('mechanism-1')?.color).toBe('#00897B')
    expect(highlighted.get('gene-2')?.color).toBe('rgba(251, 140, 0, 0.3)')
    expect(highlighted.get('drug-2')?.color).toBe('rgba(30, 136, 229, 0.3)')

    // Relationships inside the hovered connection keep their color; the rest fade
    // with the nodes.
    const highlightedRels = latestRelationshipsById()
    expect(highlightedRels.get('harbors-1')?.color).toBe('#607D8B')
    expect(highlightedRels.get('confers-1')?.color).toBe('#90A4AE')
    expect(highlightedRels.get('uses-1')?.color).toBe('#90A4AE')
    expect(highlightedRels.get('harbors-2')?.color).toBe('rgba(96, 125, 139, 0.3)')
    expect(highlightedRels.get('confers-2')?.color).toBe('rgba(144, 164, 174, 0.3)')

    hover(undefined)
    advance(HOVER_DIM_TRANSITION_MS * 2)

    const restored = latestNodesById()
    expect(restored.get('gene-2')?.color).toBe('#FB8C00')
    expect(restored.get('drug-2')?.color).toBe('#1E88E5')
    expect(latestRelationshipsById().get('harbors-2')?.color).toBe('#607D8B')
  })

  it('dims large graphs immediately instead of re-styling every element per frame', () => {
    const genes = Array.from({ length: HOVER_DIM_ANIMATION_MAX_ELEMENTS }, (_, index) =>
      makeNode(`gene-${index + 1}`, 'ResistanceGene'),
    )
    render(
      <GraphCanvas {...makeProps({ graphState: makeGraphState([makeNode('pathogen-1'), ...genes]) })} />,
    )

    hover(nodeElement('gene-1'))

    expect(latestNodesById().get('gene-2')?.color).toBe('rgba(251, 140, 0, 0.3)')
  })

  it('clears highlighting when the hovered node is hidden by a layer toggle', () => {
    const props = makeProps()
    const { rerender } = render(<GraphCanvas {...props} />)

    hover(nodeElement('gene-1'))
    expect(latestNodesById().get('pathogen-1')?.color).toBe('#E53935')

    rerender(
      <GraphCanvas
        {...props}
        displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showResistanceGenes: false }}
      />,
    )

    // The hovered gene is gone, so no stale hover state may dim the remaining graph.
    expect(latestNodesById().get('pathogen-1')?.color).toBe('#E53935')
    // The drug class lost its only link with the gene, so it is cleaned up too.
    expect(latestNodesById().has('drug-1')).toBe(false)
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

  it('hides protected nodes when their layer is explicitly toggled off', () => {
    render(
      <GraphCanvas
        {...makeProps()}
        displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showDrugClasses: false }}
        protectedNodeIds={['drug-1']}
      />,
    )

    // The legend toggle wins over protection, e.g. an antibiotic highlighted from the
    // Antibiotics tab still disappears when the Drug class layer is switched off.
    expect(visibleNodeIds()).not.toContain('drug-1')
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
