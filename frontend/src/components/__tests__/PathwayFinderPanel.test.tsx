// @vitest-environment jsdom
import '../../test/setupDom'

import { act, cleanup, screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowseEntity } from '../../db/browseQueries'
import { DEFAULT_ACTIVE_QUERY, type ActiveQuery } from '../../queryPresets'
import {
  deferred,
  makeDefaultFilters,
  renderWithProps,
} from '../../test/componentTestUtils'
import {
  PathwayFinderPanel,
  type PathwayFinderPanelProps,
} from '../PathwayFinderPanel'

const browseQueryMocks = vi.hoisted(() => ({
  listBrowseEntities: vi.fn(),
}))

vi.mock('../../db/browseQueries', () => browseQueryMocks)

const PATHOGENS: BrowseEntity[] = [
  {
    id: 'path_klebsiella_pneumoniae',
    name: 'Klebsiella pneumoniae',
    label: 'Pathogen',
    geneCount: 12,
    plasmidBorneCount: 4,
    isPriority: true,
  },
  {
    id: 'path_ecoli',
    name: 'Escherichia coli',
    label: 'Pathogen',
    geneCount: 8,
    plasmidBorneCount: 1,
    isPriority: false,
  },
]

const DRUG_CLASSES: BrowseEntity[] = [
  {
    id: 'drug_carbapenem',
    name: 'carbapenem',
    label: 'DrugClass',
    geneCount: 20,
    plasmidBorneCount: 7,
    isPriority: false,
  },
]

const ACTIVE_PATHWAY = {
  type: 'pathway',
  pathogenId: PATHOGENS[0].id,
  drugClassId: DRUG_CLASSES[0].id,
  pathogenName: PATHOGENS[0].name,
  drugClassName: DRUG_CLASSES[0].name,
} as const satisfies ActiveQuery

function makeProps(
  overrides: Partial<PathwayFinderPanelProps> = {},
): PathwayFinderPanelProps {
  return {
    filters: makeDefaultFilters(),
    disabled: false,
    activeQuery: DEFAULT_ACTIVE_QUERY,
    pathwayFound: null,
    onTracePathway: vi.fn(),
    ...overrides,
  }
}

function renderPanel(overrides: Partial<PathwayFinderPanelProps> = {}) {
  return renderWithProps(PathwayFinderPanel, makeProps(overrides))
}

async function waitForOptions() {
  await waitFor(() => {
    expect(
      (screen.getByRole('combobox', { name: 'Pathogen' }) as HTMLInputElement).disabled,
    ).toBe(false)
    expect(
      (screen.getByRole('combobox', { name: 'Drug class' }) as HTMLInputElement).disabled,
    ).toBe(false)
  })
}

async function selectOption(user: UserEvent, label: string, optionName: string) {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(await screen.findByRole('option', { name: optionName }))
}

beforeEach(() => {
  browseQueryMocks.listBrowseEntities.mockReset()
  browseQueryMocks.listBrowseEntities.mockImplementation((dimension: string) =>
    Promise.resolve(dimension === 'Pathogen' ? PATHOGENS : DRUG_CLASSES),
  )
})

afterEach(cleanup)

describe('PathwayFinderPanel', () => {
  it('loads searchable options for both dimensions with the current filters', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()
    await waitForOptions()

    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledTimes(2)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledWith('Pathogen', props.filters)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledWith('DrugClass', props.filters)

    await user.click(screen.getByRole('combobox', { name: 'Pathogen' }))
    expect(await screen.findByRole('option', { name: 'Klebsiella pneumoniae' })).toBeDefined()
    expect(screen.getByRole('option', { name: 'Escherichia coli' })).toBeDefined()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('combobox', { name: 'Drug class' }))
    expect(await screen.findByRole('option', { name: 'carbapenem' })).toBeDefined()
  })

  it('refreshes both option lists when filters change', async () => {
    const { props, rerender } = renderPanel()
    await waitForOptions()
    const nextFilters = { ...props.filters, minPrevalence: 5 }

    rerender(<PathwayFinderPanel {...props} filters={nextFilters} />)
    await waitForOptions()

    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledTimes(4)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledWith('Pathogen', nextFilters)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledWith('DrugClass', nextFilters)
  })

  it('disables submit until both values are selected and submits all four values', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()
    const submit = screen.getByRole('button', { name: 'Trace pathway' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    await waitForOptions()
    expect(submit.disabled).toBe(true)

    await selectOption(user, 'Pathogen', 'Klebsiella pneumoniae')
    expect(submit.disabled).toBe(true)
    await selectOption(user, 'Drug class', 'carbapenem')
    expect(submit.disabled).toBe(false)

    await user.click(submit)

    expect(props.onTracePathway).toHaveBeenCalledExactlyOnceWith({
      pathogenId: 'path_klebsiella_pneumoniae',
      drugClassId: 'drug_carbapenem',
      pathogenName: 'Klebsiella pneumoniae',
      drugClassName: 'carbapenem',
    })
  })

  it('keeps submit disabled while the panel is disabled', async () => {
    const { props } = renderPanel({ activeQuery: ACTIVE_PATHWAY, disabled: true })
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())

    expect(
      (screen.getByRole('button', { name: 'Trace pathway' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    expect(props.onTracePathway).not.toHaveBeenCalled()
  })

  it('shows the empty-pathway banner only for the matching active query', async () => {
    const { props, rerender } = renderPanel({
      activeQuery: ACTIVE_PATHWAY,
      pathwayFound: false,
    })

    expect(await screen.findByText(/No resistance gene under the current filters/)).toBeDefined()
    expect(screen.getByText(/lower\s+Minimum prevalence/)).toBeDefined()
    expect(screen.getByText(/Priority pathogens only/)).toBeDefined()

    rerender(
      <PathwayFinderPanel
        {...props}
        activeQuery={{ ...ACTIVE_PATHWAY, pathogenId: PATHOGENS[1].id }}
      />,
    )

    expect(screen.queryByText(/No resistance gene under the current filters/)).toBeNull()
  })

  it('clears the empty-pathway banner when the selection changes', async () => {
    const user = userEvent.setup()
    renderPanel({ activeQuery: ACTIVE_PATHWAY, pathwayFound: false })
    await waitForOptions()
    expect(screen.getByText(/No resistance gene under the current filters/)).toBeDefined()

    await selectOption(user, 'Pathogen', 'Escherichia coli')

    expect(screen.queryByText(/No resistance gene under the current filters/)).toBeNull()
  })

  it('clears a stale empty-pathway banner when filters change', async () => {
    const { props, rerender } = renderPanel({
      activeQuery: ACTIVE_PATHWAY,
      pathwayFound: false,
    })
    expect(await screen.findByText(/No resistance gene under the current filters/)).toBeDefined()

    const nextFilters = { ...props.filters, minPrevalence: 0 }
    rerender(<PathwayFinderPanel {...props} filters={nextFilters} />)

    expect(screen.queryByText(/No resistance gene under the current filters/)).toBeNull()

    rerender(
      <PathwayFinderPanel {...props} filters={nextFilters} pathwayFound={null} />,
    )
    rerender(
      <PathwayFinderPanel {...props} filters={nextFilters} pathwayFound={false} />,
    )

    expect(screen.getByText(/No resistance gene under the current filters/)).toBeDefined()
  })

  it('shows deterministic graph counts for a found pathway', async () => {
    renderPanel({
      activeQuery: ACTIVE_PATHWAY,
      pathwayFound: true,
      pathwaySummary: { resistanceGenes: 3, mechanisms: 2 },
    })

    expect(await screen.findByText('3 resistance genes · 2 mechanisms')).toBeDefined()
    expect(screen.queryByText(/No resistance gene under the current filters/)).toBeNull()
  })

  it('uses singular summary counts for a single gene and mechanism', async () => {
    renderPanel({
      activeQuery: ACTIVE_PATHWAY,
      pathwayFound: true,
      pathwaySummary: { resistanceGenes: 1, mechanisms: 1 },
    })

    expect(await screen.findByText('1 resistance gene · 1 mechanism')).toBeDefined()
  })

  it('shows loading states and disables both selects and submit while options load', async () => {
    const pathogenRequest = deferred<BrowseEntity[]>()
    const drugClassRequest = deferred<BrowseEntity[]>()
    browseQueryMocks.listBrowseEntities.mockImplementation((dimension: string) =>
      dimension === 'Pathogen' ? pathogenRequest.promise : drugClassRequest.promise,
    )
    renderPanel()

    expect(screen.getAllByRole('status').map((status) => status.textContent)).toEqual([
      'Loading pathogens…',
      'Loading drug classes…',
    ])
    for (const label of ['Pathogen', 'Drug class']) {
      expect((screen.getByRole('combobox', { name: label }) as HTMLInputElement).disabled).toBe(
        true,
      )
    }
    expect(
      (screen.getByRole('button', { name: 'Trace pathway' }) as HTMLButtonElement).disabled,
    ).toBe(true)

    await act(async () => {
      pathogenRequest.resolve(PATHOGENS)
      drugClassRequest.resolve(DRUG_CLASSES)
      await Promise.all([pathogenRequest.promise, drugClassRequest.promise])
    })

    await waitForOptions()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows an inline error when either option query fails', async () => {
    browseQueryMocks.listBrowseEntities.mockImplementation((dimension: string) =>
      dimension === 'Pathogen'
        ? Promise.reject(new Error('database unavailable'))
        : Promise.resolve(DRUG_CLASSES),
    )
    renderPanel()

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Unable to load pathogens: database unavailable',
    )
    expect(screen.queryByRole('status')).toBeNull()
    expect(
      (screen.getByRole('button', { name: 'Trace pathway' }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })
})
