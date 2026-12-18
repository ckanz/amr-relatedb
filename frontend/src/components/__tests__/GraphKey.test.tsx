// @vitest-environment jsdom
import '../../test/setupDom'

import type NVL from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps } from '@neo4j-nvl/react'
import { cleanup, render, screen, within } from '@testing-library/react'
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
        counts={{ resistanceGenes: 2, drugClasses: 3, mechanisms: 0 }}
        {...overrides}
      />,
    )
    return onChange
  }

  it('combines each relationship with its node label, relationship first, without a pathogen filter', () => {
    renderKey({}, { showMechanisms: true, showUsesMechanism: true, plasmidOnly: true })

    const button = (name: RegExp) => screen.getByRole('button', { name })
    const pressed = (name: RegExp) => button(name).getAttribute('aria-pressed')
    expect(pressed(/Resistance gene/)).toBe('true')
    expect(pressed(/Drug class/)).toBe('true')
    expect(pressed(/Mechanism/)).toBe('true')
    expect(pressed(/Spreadable only/)).toBe('true')
    expect(pressed(/Chromosomal only/)).toBe('false')

    const resistance = button(/Resistance gene/).textContent ?? ''
    expect(resistance.indexOf('HARBORS')).toBeLessThan(resistance.indexOf('Resistance gene'))
    const drugClass = button(/Drug class/).textContent ?? ''
    expect(drugClass.indexOf('CONFERS_RESISTANCE_TO')).toBeLessThan(drugClass.indexOf('Drug class'))
    const mechanism = button(/Mechanism/).textContent ?? ''
    expect(mechanism.indexOf('USES_MECHANISM')).toBeLessThan(mechanism.indexOf('Mechanism'))

    // Screen readers get plain words instead of the underscored relationship types.
    expect(button(/Resistance gene/).getAttribute('aria-label')).toBe(
      'Resistance gene, 2 loaded, with harbors links',
    )
    expect(button(/Drug class/).getAttribute('aria-label')).toBe(
      'Drug class, 3 loaded, with confers resistance to links',
    )
    expect(button(/Mechanism/).getAttribute('aria-label')).toBe(
      'Mechanism, with uses mechanism links',
    )
    expect(button(/Spreadable only/).querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')

    expect(screen.queryByRole('button', { name: /Pathogen/ })).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(5)
  })

  it('separates the HARBORS filters with a divider and gives both a filter icon', () => {
    renderKey()

    const group = screen.getByRole('group', { name: 'Graph layers' })
    const divider = within(group).getByRole('separator')
    const spreadable = screen.getByRole('button', { name: /Spreadable only/ })
    const chromosomal = screen.getByRole('button', { name: /Chromosomal only/ })

    expect(divider.getAttribute('aria-orientation')).toBe('horizontal')
    expect(divider.compareDocumentPosition(spreadable) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(chromosomal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(spreadable.querySelector('svg')).not.toBeNull()
    expect(chromosomal.querySelector('svg')).not.toBeNull()
    // Only the two HARBORS filters get the filter icon.
    expect(screen.getByRole('button', { name: /Resistance gene/ }).querySelector('svg')).toBeNull()
  })

  it('makes the HARBORS filters mutually exclusive and both reduce the graph when on', async () => {
    const user = userEvent.setup()
    const onChange = renderKey()

    // Both are off by default: every HARBORS link is shown.
    expect(screen.getByRole('button', { name: /Spreadable only/ }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: /Chromosomal only/ }).getAttribute('aria-pressed')).toBe('false')

    await user.click(screen.getByRole('button', { name: /Chromosomal only/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      plasmidOnly: false,
      showPlasmidBorne: false,
    })
  })

  it('switches from one HARBORS filter to the other and back to showing all', async () => {
    const user = userEvent.setup()
    const onChange = renderKey({}, { plasmidOnly: true })

    expect(screen.getByRole('button', { name: /Spreadable only/ }).getAttribute('aria-pressed')).toBe('true')

    await user.click(screen.getByRole('button', { name: /Chromosomal only/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      plasmidOnly: false,
      showPlasmidBorne: false,
    })

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      plasmidOnly: false,
      showPlasmidBorne: true,
    })
  })

  it('shows a combined toggle as off when its node and relationship flags disagree', () => {
    renderKey({}, { showMechanisms: true, showUsesMechanism: false })

    expect(screen.getByRole('button', { name: /Mechanism/ }).getAttribute('aria-pressed')).toBe(
      'false',
    )
  })

  it('shows live loaded-node counts on the node label toggles', () => {
    renderKey()

    expect(screen.getByRole('button', { name: /Drug class/ }).textContent).toContain('3')
    expect(screen.getByRole('button', { name: /Mechanism/ }).textContent).not.toContain('1')
  })

  it('reports the full next options object when a combined label is toggled', async () => {
    const user = userEvent.setup()
    const onChange = renderKey()

    await user.click(screen.getByRole('button', { name: /Drug class/ }))

    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showDrugClasses: false,
      showConfersResistance: false,
    })
  })

  it('switches each node label and its incoming relationship together', async () => {
    const user = userEvent.setup()
    const onChange = renderKey()

    await user.click(screen.getByRole('button', { name: /Drug class/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showDrugClasses: false,
      showConfersResistance: false,
    })

    await user.click(screen.getByRole('button', { name: /Mechanism/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
      showUsesMechanism: true,
    })

    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      plasmidOnly: true,
      showPlasmidBorne: true,
    })
  })

  it('disables drug class and mechanism while resistance genes and HARBORS are off', async () => {
    const user = userEvent.setup()
    const onChange = renderKey(
      {},
      { showResistanceGenes: false, showHarbors: false, showMechanisms: true, showUsesMechanism: true },
    )

    const drugClass = screen.getByRole('button', { name: /Drug class/ }) as HTMLButtonElement
    const mechanism = screen.getByRole('button', { name: /Mechanism/ }) as HTMLButtonElement
    expect(drugClass.disabled).toBe(true)
    expect(mechanism.disabled).toBe(true)

    await user.click(drugClass)
    await user.click(mechanism)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('switches drug class and mechanism off with genes and restores them with genes', async () => {
    const user = userEvent.setup()
    function StatefulKey() {
      const [options, setOptions] = useState<GraphDisplayOptions>({
        ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
        showMechanisms: true,
        showUsesMechanism: true,
      })
      return (
        <GraphKey
          displayOptions={options}
          onDisplayOptionsChange={setOptions}
          filters={makeDefaultFilters()}
          counts={{ resistanceGenes: 2, drugClasses: 3, mechanisms: 1 }}
        />
      )
    }
    render(<StatefulKey />)
    const pressed = (name: RegExp) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed')

    await user.click(screen.getByRole('button', { name: /Resistance gene/ }))
    expect(pressed(/Drug class/)).toBe('false')
    expect(pressed(/Mechanism/)).toBe('false')

    await user.click(screen.getByRole('button', { name: /Resistance gene/ }))
    expect(pressed(/Drug class/)).toBe('true')
    expect(pressed(/Mechanism/)).toBe('true')
  })

  it('falls back to the default dependent layers when genes were already off', async () => {
    const user = userEvent.setup()
    const onChange = renderKey(
      {},
      {
        showResistanceGenes: false,
        showHarbors: false,
        showDrugClasses: false,
        showConfersResistance: false,
      },
    )

    await user.click(screen.getByRole('button', { name: /Resistance gene/ }))

    expect(onChange).toHaveBeenLastCalledWith(DEFAULT_GRAPH_DISPLAY_OPTIONS)
  })

  it('turns both flags on when a half-enabled combined toggle is clicked', async () => {
    const user = userEvent.setup()
    const onChange = renderKey({}, { showMechanisms: true, showUsesMechanism: false })

    await user.click(screen.getByRole('button', { name: /Mechanism/ }))

    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
      showUsesMechanism: true,
    })
  })

  it('always shows the priority colour and keeps the non-priority swatch in step with the filter', () => {
    const { rerender } = render(
      <GraphKey
        displayOptions={DEFAULT_GRAPH_DISPLAY_OPTIONS}
        onDisplayOptionsChange={vi.fn()}
        filters={makeDefaultFilters({ priorityOnly: false })}
        counts={{ resistanceGenes: 2, drugClasses: 3, mechanisms: 0 }}
      />,
    )

    expect(screen.getByText('Priority pathogen')).toBeDefined()
    expect(screen.getByText('Non-priority pathogen')).toBeDefined()

    rerender(
      <GraphKey
        displayOptions={DEFAULT_GRAPH_DISPLAY_OPTIONS}
        onDisplayOptionsChange={vi.fn()}
        filters={makeDefaultFilters({ priorityOnly: true })}
        counts={{ resistanceGenes: 2, drugClasses: 3, mechanisms: 0 }}
      />,
    )

    expect(screen.getByText('Priority pathogen')).toBeDefined()
    expect(screen.queryByText('Non-priority pathogen')).toBeNull()
  })

  it('shows the focus summary at the top of the legend only when something is focused', () => {
    renderKey({ focusSummary: 'Comparing 3 pathogens' })
    expect(screen.getByText('Comparing 3 pathogens')).toBeDefined()

    cleanup()
    renderKey()
    expect(screen.queryByText(/Focused on|Comparing/)).toBeNull()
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
        theme="dark"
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

    // One click shows mechanisms together with their USES_MECHANISM links.
    await user.click(screen.getByRole('button', { name: /Mechanism/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1', 'm1'])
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

  it('hides a node group together with the relationship leading to it and disables dependents', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(screen.getByRole('button', { name: /Resistance gene/ }))
    // Drug classes connect only through genes, so they switch off with them.
    expect(visibleIds()).toEqual(['p1'])
    expect(latestProps().rels?.map((r) => r.type) ?? []).toEqual([])
    const drugClass = screen.getByRole('button', { name: /Drug class/ }) as HTMLButtonElement
    expect(drugClass.disabled).toBe(true)
    expect(drugClass.getAttribute('aria-pressed')).toBe('false')
    expect((screen.getByRole('button', { name: /Mechanism/ }) as HTMLButtonElement).disabled).toBe(
      true,
    )

    await user.click(screen.getByRole('button', { name: /Resistance gene/ }))
    expect(visibleIds()).toEqual(['p1', 'g1', 'g2', 'd1'])
    expect(latestProps().rels?.map((r) => r.type)).toEqual([
      'HARBORS',
      'HARBORS',
      'CONFERS_RESISTANCE_TO',
    ])
    expect((screen.getByRole('button', { name: /Drug class/ }) as HTMLButtonElement).disabled).toBe(
      false,
    )
  })

  it('keeps bacteria pinned while other key entries are toggled', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    expect(latestProps().nodes.find((n) => n.id === 'p1')?.pinned).toBe(true)
    await user.click(screen.getByRole('button', { name: /Spreadable only/ }))
    await user.click(screen.getByRole('button', { name: /Drug class/ }))
    expect(latestProps().nodes.find((n) => n.id === 'p1')?.pinned).toBe(true)
  })

  it('shows the focus summary it is given, not one derived from protected node IDs', () => {
    const props = {
      filters: makeDefaultFilters(),
      isReady: true,
      graphState,
      expansion: makeExpansion(),
      layout: 'forceDirected' as const,
      onLayoutChange: vi.fn(),
      theme: 'dark' as const,
      displayOptions: DEFAULT_GRAPH_DISPLAY_OPTIONS,
      onDisplayOptionsChange: vi.fn(),
      protectedNodeIds: ['p1'],
    }
    const { rerender } = render(<GraphCanvas {...props} />)

    // Protected IDs alone (e.g. an MCP search result) produce no summary.
    const key = screen.getByRole('complementary', { name: 'Graph key' })
    expect(within(key).queryByText(/Focused on|Comparing/)).toBeNull()

    rerender(<GraphCanvas {...props} focusSummary="Focused on 1 pathogen" />)
    expect(within(key).getByText('Focused on 1 pathogen')).toBeDefined()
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
        theme="dark"
        displayOptions={DEFAULT_GRAPH_DISPLAY_OPTIONS}
        onDisplayOptionsChange={vi.fn()}
      />,
    )

    expect(screen.queryByText('Graph key')).toBeNull()
  })
})
