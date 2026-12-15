// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NodeExpansionApi } from '../../hooks/useNodeExpansion'
import {
  deferred,
  makeDefaultFilters,
  makeExpansion,
  makeGraphState,
} from '../../test/componentTestUtils'
import type { GraphNode, QueryFilters } from '../../types/amr'
import type {
  InspectorLoaders,
  NodeDetails,
  PrevalenceBreakdown,
  PrevalenceBreakdownRow,
} from '../../types/inspector'
import { InspectorDrawer } from '../InspectorDrawer'
import { DEFAULT_BREAKDOWN_LIMIT } from '../inspectorHelpers'

const selectedNode = {
  id: 'gene-1',
  label: 'ResistanceGene',
  properties: { name: 'KPC-2' },
} as const

const details: NodeDetails = {
  node: {
    ...selectedNode,
    properties: {
      ...selectedNode.properties,
      aroAccession: 'ARO:3002312',
      geneFamily: 'KPC',
    },
  },
  neighborCounts: { HARBORS: 2 },
  harbors: { total: 3, matching: 2, plasmidBorne: 1 },
}

const emptyBreakdown: PrevalenceBreakdown = { rows: [], totalMatching: 0 }
const FILTERS = makeDefaultFilters()

const breakdownRow: PrevalenceBreakdownRow = {
  counterpartId: 'pathogen-1',
  counterpartName: 'Klebsiella pneumoniae',
  isPriority: true,
  perfectPct: 95,
  perfectSource: 'CARD',
  perfectChromosomePct: 40,
  perfectPlasmidPct: 55,
  perfectWgsPct: 60,
  perfectGenomicIslandPct: 5,
  strictVariantPct: 98,
  strictVariantSource: 'NCBI',
  strictVariantChromosomePct: 42,
  strictVariantPlasmidPct: 56,
  strictVariantWgsPct: 62,
  strictVariantGenomicIslandPct: 6,
}

interface RenderDrawerOptions {
  node?: GraphNode
  filters?: QueryFilters
  expansion?: NodeExpansionApi
}

function renderDrawer(loaders: InspectorLoaders, options: RenderDrawerOptions = {}) {
  const node = options.node ?? selectedNode
  return render(
    <InspectorDrawer
      filters={options.filters ?? FILTERS}
      graphState={makeGraphState([node], { selectedNodeId: node.id })}
      expansion={options.expansion ?? makeExpansion()}
      loaders={loaders}
    />,
  )
}

function successfulLoaders(
  nodeDetails: NodeDetails = details,
  breakdown: PrevalenceBreakdown = emptyBreakdown,
): InspectorLoaders {
  return {
    loadDetails: vi.fn().mockResolvedValue(nodeDetails),
    loadBreakdown: vi.fn().mockResolvedValue(breakdown),
  }
}

afterEach(cleanup)

describe('InspectorDrawer loaders', () => {
  it('renders details returned by the injected loaders', async () => {
    const loaders: InspectorLoaders = {
      loadDetails: vi.fn().mockResolvedValue(details),
      loadBreakdown: vi.fn().mockResolvedValue(emptyBreakdown),
    }

    renderDrawer(loaders)

    expect(
      await screen.findByRole('link', {
        name: /ARO:3002312.*opens in new tab/,
      }),
    ).toBeDefined()
    expect(screen.getByText('Mobile resistance (plasmid-borne)')).toBeDefined()
    expect(loaders.loadDetails).toHaveBeenCalledWith(
      selectedNode.id,
      selectedNode.label,
      FILTERS,
    )
    expect(loaders.loadBreakdown).toHaveBeenCalledWith(
      selectedNode.id,
      selectedNode.label,
      FILTERS,
      DEFAULT_BREAKDOWN_LIMIT,
    )
  })

  it('shows the loading state while injected loaders are pending', async () => {
    const pendingDetails = deferred<NodeDetails>()
    const loaders: InspectorLoaders = {
      loadDetails: vi.fn(() => pendingDetails.promise),
      loadBreakdown: vi.fn().mockResolvedValue(emptyBreakdown),
    }

    renderDrawer(loaders)

    expect((await screen.findByRole('status')).textContent).toBe('Loading node details…')

    pendingDetails.resolve(details)
    expect(
      await screen.findByRole('link', {
        name: /ARO:3002312.*opens in new tab/,
      }),
    ).toBeDefined()
  })

  it('shows an error when an injected loader rejects', async () => {
    const loaders: InspectorLoaders = {
      loadDetails: vi.fn().mockRejectedValue(new Error('loader unavailable')),
      loadBreakdown: vi.fn().mockResolvedValue(emptyBreakdown),
    }

    renderDrawer(loaders)

    expect(
      await screen.findByText('Unable to load node details: loader unavailable'),
    ).toBeDefined()
  })
})

describe('InspectorDrawer content', () => {
  it('renders formatted node properties and the plasmid badge', async () => {
    renderDrawer(successfulLoaders())

    expect(await screen.findByRole('row', { name: 'Gene family KPC' })).toBeDefined()
    expect(screen.getByRole('row', { name: 'Name KPC-2' })).toBeDefined()
    expect(
      screen.getByRole('link', { name: /ARO:3002312.*opens in new tab/ }),
    ).toHaveProperty('href', 'https://card.mcmaster.ca/aro/3002312')
    expect(screen.getByText('Mobile resistance (plasmid-borne)')).toBeDefined()
  })

  it('shows a trimmed prose description at the top without duplicating its property row', async () => {
    const describedDetails: NodeDetails = {
      ...details,
      node: {
        ...details.node,
        properties: {
          ...details.node.properties,
          description: '  KPC-2 hydrolyzes carbapenem antibiotics.  ',
        },
      },
    }
    const { container } = renderDrawer(successfulLoaders(describedDetails))

    const summary = await screen.findByLabelText('Description')
    expect(summary.textContent).toBe('KPC-2 hydrolyzes carbapenem antibiotics.')
    expect(container.querySelector('.inspector-tab-content')?.firstElementChild).toBe(summary)
    expect(screen.queryByRole('row', { name: /Description/ })).toBeNull()
  })

  it('omits empty descriptions from both the summary and properties', async () => {
    const blankDetails: NodeDetails = {
      ...details,
      node: {
        ...details.node,
        properties: { ...details.node.properties, description: '  \n ' },
      },
    }
    renderDrawer(successfulLoaders(blankDetails))

    await screen.findByRole('row', { name: 'Gene family KPC' })
    expect(screen.queryByLabelText('Description')).toBeNull()
    expect(screen.queryByRole('row', { name: /Description/ })).toBeNull()
  })

  it.each(['DrugClass', 'Mechanism'] as const)(
    'links %s ARO accessions to CARD automatically',
    async (label) => {
      const node: GraphNode = {
        id: `${label}-1`,
        label,
        properties: { name: 'CARD term', aroAccession: 'ARO:0000102' },
      }
      renderDrawer(
        successfulLoaders({
          node,
          neighborCounts: {},
          harbors: { total: 0, matching: 0, plasmidBorne: 0 },
        }),
        { node },
      )

      const link = await screen.findByRole('link', {
        name: /ARO:0000102.*opens in new tab/,
      })
      expect(link).toHaveProperty('href', 'https://card.mcmaster.ca/aro/0000102')
    },
  )

  it('renders the priority badge for a priority pathogen', async () => {
    const pathogen: GraphNode = {
      id: 'pathogen-1',
      label: 'Pathogen',
      properties: { name: 'Klebsiella pneumoniae', isPriority: true },
    }
    const pathogenDetails: NodeDetails = {
      node: pathogen,
      neighborCounts: { HARBORS_in: 1 },
      harbors: { total: 1, matching: 1, plasmidBorne: 0 },
    }
    const { container } = renderDrawer(successfulLoaders(pathogenDetails), { node: pathogen })

    expect(await screen.findByRole('heading', { name: 'Klebsiella pneumoniae' })).toBeDefined()
    const badges = container.querySelector('.inspector-badges')
    expect(badges).not.toBeNull()
    if (badges !== null) {
      expect(within(badges as HTMLElement).getByText('Priority pathogen')).toBeDefined()
      expect(within(badges as HTMLElement).getByText('Pathogen')).toBeDefined()
    }
  })

  it('switches tabs and renders prevalence rows and their distributions', async () => {
    const user = userEvent.setup()
    renderDrawer(
      successfulLoaders(details, { rows: [breakdownRow], totalMatching: 1 }),
    )

    await screen.findByRole('link', { name: /ARO:3002312.*opens in new tab/ })
    expect(screen.queryByText('Klebsiella pneumoniae')).toBeNull()

    await user.click(screen.getByRole('tab', { name: /Prevalence/ }))

    expect(screen.getByText('Klebsiella pneumoniae')).toBeDefined()
    expect(screen.getByLabelText('Priority pathogen')).toBeDefined()
    expect(screen.getByText('95%')).toBeDefined()
    expect(screen.getByText('CARD')).toBeDefined()
    expect(screen.getByText('98%')).toBeDefined()
    expect(screen.getByText('40%')).toBeDefined()
    expect(screen.getByText('55%')).toBeDefined()

    await user.click(
      screen.getByRole('button', {
        name: 'Show strict variant distribution for Klebsiella pneumoniae',
      }),
    )
    expect(screen.getByText(/Strict variant mode:/)).toBeDefined()
    expect(screen.getByText(/Chromosome 42%/)).toBeDefined()

    await user.click(screen.getByRole('tab', { name: 'Overview' }))
    expect(screen.queryByText('Klebsiella pneumoniae')).toBeNull()
    expect(
      screen.getByRole('link', { name: /ARO:3002312.*opens in new tab/ }),
    ).toBeDefined()
  })

  it('returns to the overview when a new selection has no prevalence breakdown', async () => {
    const user = userEvent.setup()
    const expansion = makeExpansion()
    const { rerender } = renderDrawer(
      successfulLoaders(details, { rows: [breakdownRow], totalMatching: 1 }),
    )

    await screen.findByRole('link', {
      name: /ARO:3002312.*opens in new tab/,
    })
    await user.click(screen.getByRole('tab', { name: /Prevalence/ }))
    expect(screen.getByRole('tab', { name: /Prevalence/ }).getAttribute('aria-selected')).toBe(
      'true',
    )

    const drugClass: GraphNode = {
      id: 'drug-1',
      label: 'DrugClass',
      properties: { name: 'carbapenem' },
    }
    const drugClassDetails: NodeDetails = {
      node: drugClass,
      neighborCounts: {},
      harbors: { total: 0, matching: 0, plasmidBorne: 0 },
    }
    rerender(
      <InspectorDrawer
        filters={FILTERS}
        graphState={makeGraphState([drugClass], { selectedNodeId: drugClass.id })}
        expansion={expansion}
        loaders={successfulLoaders(drugClassDetails)}
      />,
    )

    expect(await screen.findByRole('heading', { name: 'carbapenem' })).toBeDefined()
    expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    expect(screen.getByRole('tab', { name: /Prevalence/ }).getAttribute('aria-disabled')).toBe(
      'true',
    )
    expect(screen.queryByText('Prevalence breakdown')).toBeNull()
  })

  it('shows the empty breakdown state', async () => {
    const user = userEvent.setup()
    renderDrawer(successfulLoaders())

    await screen.findByRole('link', { name: /ARO:3002312.*opens in new tab/ })
    await user.click(screen.getByRole('tab', { name: /Prevalence/ }))

    expect(
      screen.getByText('No HARBORS relationships match the current filters.'),
    ).toBeDefined()
    expect(screen.queryByRole('table', { name: '' })).toBeNull()
  })

  it('expands neighbors for the selected node', async () => {
    const user = userEvent.setup()
    const expand = vi.fn()
    renderDrawer(successfulLoaders(), { expansion: makeExpansion({ expand }) })

    await user.click(screen.getByRole('button', { name: 'Expand Neighbors' }))

    expect(expand).toHaveBeenCalledOnce()
    expect(expand).toHaveBeenCalledWith(selectedNode.id)
  })
})
