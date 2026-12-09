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
  type NodeLabel,
} from '../../types/amr'
import { executeActiveQuery } from '../../queryPresets'
import { GraphCanvas } from '../GraphCanvas'
import { GraphKey } from '../graph/GraphKey'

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

describe('GraphKey', () => {
  function renderKey(
    overrides: Partial<Parameters<typeof GraphKey>[0]> = {},
    options: Partial<GraphDisplayOptions> = {},
  ) {
    const onChange = vi.fn()
    render(
      <GraphKey
        displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, ...options }}
        onDisplayOptionsChange={onChange}
        filters={makeDefaultFilters()}
        counts={{ pathogens: 1, resistanceGenes: 2, drugClasses: 3, mechanisms: 0 }}
        {...overrides}
      />,
    )
    return onChange
  }

  it('exposes every node label and relationship type as an aria-pressed toggle', () => {
    renderKey({}, { showMechanisms: true, plasmidOnly: true })

    const pressed = (name: RegExp) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed')
    expect(pressed(/^Pathogen/)).toBe('true')
    expect(pressed(/Resistance gene/)).toBe('true')
    expect(pressed(/Drug class/)).toBe('true')
    expect(pressed(/Mechanism/)).toBe('true')
    expect(pressed(/HARBORS/)).toBe('true')
    expect(pressed(/Plasmid-borne/)).toBe('true')
    expect(pressed(/CONFERS_RESISTANCE_TO/)).toBe('true')
    expect(pressed(/USES_MECHANISM/)).toBe('false')
    expect(pressed(/Spreadable only/)).toBe('true')
  })

  it('shows live loaded-node counts on the node label toggles', () => {
    renderKey()

    expect(screen.getByRole('button', { name: /Drug class/ }).textContent).toContain('3')
    expect(screen.getByRole('button', { name: /Mechanism/ }).textContent).not.toContain('1')
  })

  it('reports the full next options object when a node label is toggled', async () => {
    const user = userEvent.setup()
    const onChange = renderKey()

    await user.click(screen.getByRole('button', { name: /^Pathogen/ }))

    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showPathogens: false })
  })

  it('toggles each relationship type independently', async () => {
    const user = userEvent.setup()
    const onChange = renderKey()

    await user.click(screen.getByRole('button', { name: /^HARBORS/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showHarbors: false })

    await user.click(screen.getByRole('button', { name: /Plasmid-borne/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showPlasmidBorne: false,
    })

    await user.click(screen.getByRole('button', { name: /CONFERS_RESISTANCE_TO/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showConfersResistance: false,
    })

    await user.click(screen.getByRole('button', { name: /USES_MECHANISM/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showUsesMechanism: true,
    })

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, plasmidOnly: true })
  })

  it('keeps the non-priority pathogen swatch in step with the priority filter', () => {
    const { rerender } = render(
      <GraphKey
        displayOptions={DEFAULT_GRAPH_DISPLAY_OPTIONS}
        onDisplayOptionsChange={vi.fn()}
        filters={makeDefaultFilters({ priorityOnly: false })}
        counts={{ pathogens: 1, resistanceGenes: 2, drugClasses: 3, mechanisms: 0 }}
      />,
    )

    expect(screen.getByText('Non-priority pathogen')).toBeDefined()

    rerender(
      <GraphKey
        displayOptions={DEFAULT_GRAPH_DISPLAY_OPTIONS}
        onDisplayOptionsChange={vi.fn()}
        filters={makeDefaultFilters({ priorityOnly: true })}
        counts={{ pathogens: 1, resistanceGenes: 2, drugClasses: 3, mechanisms: 0 }}
      />,
    )

    expect(screen.queryByText('Non-priority pathogen')).toBeNull()
  })

  it('offers no pinning toggle because pinning is always on in the force-directed layout', () => {
    renderKey()

    expect(screen.queryByRole('button', { name: /Pin bacteria/ })).toBeNull()
  })
})

describe('GraphCanvas key toggling', () => {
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

  it('hides mechanisms by default and toggles entries instantly without querying or mutating state', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1'])
    expect(latestProps().rels?.map((r) => r.type)).toEqual(['HARBORS', 'HARBORS', 'CONFERS_RESISTANCE_TO'])

    await user.click(screen.getByRole('button', { name: /Mechanism/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1', 'm1'])
    expect(latestProps().rels?.map((r) => r.type)).not.toContain('USES_MECHANISM')

    await user.click(screen.getByRole('button', { name: /USES_MECHANISM/ }))
    expect(latestProps().rels?.map((r) => r.type)).toContain('USES_MECHANISM')

    await user.click(screen.getByRole('button', { name: /Drug class/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'm1'])
    expect(latestProps().rels?.map((r) => r.type)).not.toContain('CONFERS_RESISTANCE_TO')

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'm1'])

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    await user.click(screen.getByRole('button', { name: /Drug class/ }))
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

  it('toggles node labels and relationship types independently of each other', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(screen.getByRole('button', { name: /^Pathogen/ }))
    expect(visibleIds()).toEqual(['g1', 'g2', 'd1'])
    expect(latestProps().rels?.map((r) => r.type)).toEqual(['CONFERS_RESISTANCE_TO'])

    await user.click(screen.getByRole('button', { name: /^Pathogen/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1'])

    await user.click(screen.getByRole('button', { name: /^HARBORS/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1'])
    expect(latestProps().rels?.map((r) => r.type)).toEqual(['CONFERS_RESISTANCE_TO'])

    await user.click(screen.getByRole('button', { name: /^HARBORS/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1'])
    expect(latestProps().rels?.map((r) => r.type)).toEqual([
      'HARBORS',
      'HARBORS',
      'CONFERS_RESISTANCE_TO',
    ])
  })

  it('keeps bacteria pinned while other key entries are toggled', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    expect(latestProps().nodes.find((n) => n.id === 'p1')?.pinned).toBe(true)
    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    await user.click(screen.getByRole('button', { name: /Drug class/ }))
    expect(latestProps().nodes.find((n) => n.id === 'p1')?.pinned).toBe(true)
  })

  it('renders one key panel and no duplicate legend', () => {
    render(<Harness />)

    expect(screen.getAllByRole('complementary', { name: 'Graph key' })).toHaveLength(1)
    expect(screen.getAllByRole('group', { name: 'Graph layers' })).toHaveLength(1)
  })

  it('does not render the key for an empty graph', () => {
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

    expect(screen.queryByText('Graph key')).toBeNull()
  })
})
