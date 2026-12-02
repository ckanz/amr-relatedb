// @vitest-environment jsdom
import '../../test/setupDom'

import type NVL from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps } from '@neo4j-nvl/react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDefaultFilters, makeExpansion, makeGraphState } from '../../test/componentTestUtils'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  type GraphDisplayOptions,
  type GraphNode,
  type GraphRel,
  type LayoutMode,
  type NodeLabel,
} from '../../types/amr'
import { executeActiveQuery } from '../../queryPresets'
import { GraphCanvas } from '../GraphCanvas'
import { GraphLayerBar } from '../graph/GraphLayerBar'

const wrapper = vi.hoisted(() => vi.fn())

vi.mock('../../queryPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queryPresets')>()),
  executeActiveQuery: vi.fn(),
}))

vi.mock('@neo4j-nvl/react', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')

  return {
    InteractiveNvlWrapper: forwardRef<NVL, InteractiveNvlWrapperProps>(
      function MockInteractiveNvlWrapper(props, ref) {
        useImperativeHandle(
          ref,
          () => ({ getNodes: () => [], fit: vi.fn(), setNodePositions: vi.fn() }) as unknown as NVL,
        )
        wrapper(props)
        return <div data-testid="nvl-wrapper" />
      },
    ),
  }
})

function node(id: string, label: NodeLabel, properties: Record<string, unknown> = {}): GraphNode {
  return { id, label, properties: { name: id, ...properties } }
}

function rel(id: string, type: string, from: string, to: string, properties = {}): GraphRel {
  return { id, type, from, to, properties }
}

const NODES = [
  node('p1', 'Pathogen'),
  node('g1', 'ResistanceGene'),
  node('g2', 'ResistanceGene'),
  node('d1', 'DrugClass'),
  node('m1', 'Mechanism'),
]
const RELATIONSHIPS = new Map<string, GraphRel>([
  ['h1', rel('h1', 'HARBORS', 'p1', 'g1', { perfectPlasmidPct: 80, perfectPct: 100 })],
  ['h2', rel('h2', 'HARBORS', 'p1', 'g2', { perfectPlasmidPct: 0, perfectPct: 100 })],
  ['c1', rel('c1', 'CONFERS_RESISTANCE_TO', 'g1', 'd1')],
  ['u1', rel('u1', 'USES_MECHANISM', 'g1', 'm1')],
])

function latestProps(): InteractiveNvlWrapperProps {
  return wrapper.mock.calls.at(-1)?.[0] as InteractiveNvlWrapperProps
}

function visibleIds(): string[] {
  return latestProps().nodes.map((n) => n.id)
}

beforeEach(() => wrapper.mockClear())
afterEach(cleanup)

describe('GraphLayerBar', () => {
  function renderBar(
    overrides: Partial<Parameters<typeof GraphLayerBar>[0]> = {},
    options: Partial<GraphDisplayOptions> = {},
  ) {
    const onChange = vi.fn()
    render(
      <GraphLayerBar
        displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, ...options }}
        onDisplayOptionsChange={onChange}
        effectiveLayout="forceDirected"
        pathogenCount={2}
        counts={{ drugClasses: 3, mechanisms: 0 }}
        {...overrides}
      />,
    )
    return onChange
  }

  it('exposes plain-English pills with aria-pressed reflecting display options', () => {
    renderBar({}, { plasmidOnly: true })

    const pressed = (name: RegExp) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed')
    expect(pressed(/Antibiotics/)).toBe('true')
    expect(pressed(/How it resists/)).toBe('false')
    expect(pressed(/Spreadable only/)).toBe('true')
    expect(pressed(/Gene families/)).toBe('false')
    expect(pressed(/Pin bacteria/)).toBe('true')
    expect(screen.getByRole('button', { name: /Antibiotics/ }).textContent).toContain('3')
  })

  it('reports the full next options object when a pill is toggled', async () => {
    const user = userEvent.setup()
    const onChange = renderBar()

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))

    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, plasmidOnly: true })
  })

  it('disables gene families in circular layout', () => {
    renderBar({ effectiveLayout: 'circular' })

    expect(
      (screen.getByRole('button', { name: /Gene families/ }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it.each([
    {
      scenario: 'hierarchical layout',
      overrides: { effectiveLayout: 'hierarchical' as LayoutMode },
    },
    { scenario: 'no pathogens', overrides: { pathogenCount: 0 } },
    { scenario: 'more than six pathogens', overrides: { pathogenCount: 7 } },
  ])('disables pinning for $scenario', ({ overrides }) => {
    renderBar(overrides)

    expect(
      (screen.getByRole('button', { name: /Pin bacteria/ }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it.each([1, 2, 6])('enables pinning in force-directed layout for %i pathogens', (count) => {
    renderBar({ pathogenCount: count })

    expect(
      (screen.getByRole('button', { name: /Pin bacteria/ }) as HTMLButtonElement).disabled,
    ).toBe(false)
  })
})

describe('GraphCanvas layer toggling', () => {
  function Harness({ initial = DEFAULT_GRAPH_DISPLAY_OPTIONS }: { initial?: GraphDisplayOptions }) {
    const [displayOptions, setDisplayOptions] = useState(initial)
    return (
      <GraphCanvas
        filters={makeDefaultFilters()}
        isReady
        graphState={graphState}
        expansion={makeExpansion()}
        layout="forceDirected"
        onLayoutChange={vi.fn()}
        displayOptions={displayOptions}
        onDisplayOptionsChange={setDisplayOptions}
      />
    )
  }
  const graphState = makeGraphState(NODES, { relationships: RELATIONSHIPS, selectedNodeId: 'g1' })

  it('hides mechanisms by default and toggles layers instantly without querying or mutating state', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1'])

    await user.click(screen.getByRole('button', { name: /How it resists/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1', 'm1'])
    expect(latestProps().rels?.map((r) => r.type)).toContain('USES_MECHANISM')

    await user.click(screen.getByRole('button', { name: /Antibiotics/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'm1'])

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'm1'])

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    await user.click(screen.getByRole('button', { name: /Antibiotics/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1', 'm1'])

    expect(executeActiveQuery).not.toHaveBeenCalled()
    expect(graphState.replace).not.toHaveBeenCalled()
    expect(graphState.merge).not.toHaveBeenCalled()
    expect(graphState.clear).not.toHaveBeenCalled()
    expect(graphState.setSelectedNodeId).not.toHaveBeenCalled()
    expect(graphState.selectedNodeId).toBe('g1')
    expect(graphState.nodes.size).toBe(NODES.length)
    expect(graphState.relationships.size).toBe(RELATIONSHIPS.size)
  })

  it('toggles gene-family clustering and unpins bacteria through the bar', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    expect(latestProps().nodes.find((n) => n.id === 'p1')?.pinned).toBe(true)
    await user.click(screen.getByRole('button', { name: /Pin bacteria/ }))
    expect(latestProps().nodes.some((n) => n.pinned === true)).toBe(false)

    expect(latestProps().nvlOptions?.layoutOptions).toEqual({})
    await user.click(screen.getByRole('button', { name: /Gene families/ }))
    expect(latestProps().nvlOptions?.layoutOptions).toHaveProperty('clustering')
  })

  it('does not render the bar for an empty graph', () => {
    render(
      <GraphCanvas
        filters={makeDefaultFilters()}
        isReady
        graphState={makeGraphState([])}
        expansion={makeExpansion()}
        layout="forceDirected"
        onLayoutChange={vi.fn()}
        displayOptions={DEFAULT_GRAPH_DISPLAY_OPTIONS}
        onDisplayOptionsChange={vi.fn()}
      />,
    )

    expect(screen.queryByRole('group', { name: 'Graph layers' })).toBeNull()
  })
})
