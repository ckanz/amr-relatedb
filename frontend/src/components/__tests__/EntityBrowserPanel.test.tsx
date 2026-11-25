// @vitest-environment jsdom
import '../../test/setupDom'

import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowseEntity } from '../../db/browseQueries'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import {
  EntityBrowserPanel,
  type EntityBrowserPanelProps,
} from '../EntityBrowserPanel'

const browseQueryMocks = vi.hoisted(() => ({
  listBrowseEntities: vi.fn(),
}))

vi.mock('../../db/browseQueries', () => browseQueryMocks)

const PATHOGENS: BrowseEntity[] = [
  {
    id: 'path_klebsiella',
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
    name: 'Carbapenem',
    label: 'DrugClass',
    geneCount: 20,
    plasmidBorneCount: 7,
    isPriority: false,
  },
]

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve
    reject = promiseReject
  })

  return { promise, resolve, reject }
}

function makeProps(
  overrides: Partial<EntityBrowserPanelProps> = {},
): EntityBrowserPanelProps {
  return {
    filters: { ...DEFAULT_QUERY_FILTERS },
    disabled: false,
    onSelectEntity: vi.fn(),
    ...overrides,
  }
}

function renderPanel(overrides: Partial<EntityBrowserPanelProps> = {}) {
  const props = makeProps(overrides)
  return { props, ...render(<EntityBrowserPanel {...props} />) }
}

beforeEach(() => {
  browseQueryMocks.listBrowseEntities.mockReset()
  browseQueryMocks.listBrowseEntities.mockResolvedValue(PATHOGENS)
})

afterEach(cleanup)

describe('EntityBrowserPanel', () => {
  it('queries the initial pathogen dimension with the current filters', async () => {
    const { props } = renderPanel()

    expect(await screen.findByText('Klebsiella pneumoniae')).toBeDefined()
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledExactlyOnceWith(
      'Pathogen',
      props.filters,
    )
    expect(screen.getByText('2 matching pathogens')).toBeDefined()
    expect(screen.getByRole('list', { name: 'Browse Pathogen' })).toBeDefined()
  })

  it('re-queries when the dimension changes', async () => {
    const user = userEvent.setup()
    browseQueryMocks.listBrowseEntities.mockImplementation((dimension) =>
      Promise.resolve(dimension === 'Pathogen' ? PATHOGENS : DRUG_CLASSES),
    )
    const { props } = renderPanel()
    await screen.findByText('Klebsiella pneumoniae')

    await user.click(screen.getByRole('button', { name: 'Drug Classes' }))

    expect(await screen.findByText('Carbapenem')).toBeDefined()
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledTimes(2)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenLastCalledWith(
      'DrugClass',
      props.filters,
    )
    expect(screen.queryByText('Klebsiella pneumoniae')).toBeNull()
    expect(screen.getByText('1 matching drug classes')).toBeDefined()
  })

  it('re-queries for new filters but not for an unchanged render', async () => {
    const { props, rerender } = renderPanel()
    await screen.findByText('Klebsiella pneumoniae')

    rerender(<EntityBrowserPanel {...props} />)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledTimes(1)

    const nextFilters = { ...props.filters, minPrevalence: 1 }
    rerender(<EntityBrowserPanel {...props} filters={nextFilters} />)

    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledTimes(2)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenLastCalledWith(
      'Pathogen',
      nextFilters,
    )
  })

  it('filters the fetched names client-side with trimmed, case-insensitive text', async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText('Klebsiella pneumoniae')

    await user.type(screen.getByRole('textbox', { name: 'Filter entities' }), '  KLEB  ')

    expect(screen.getByText('Klebsiella pneumoniae')).toBeDefined()
    expect(screen.queryByText('Escherichia coli')).toBeNull()
    expect(screen.getByText('1 matching pathogens')).toBeDefined()
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledTimes(1)
  })

  it('shows priority, gene, and plasmid metadata only where applicable', async () => {
    renderPanel()
    const priorityItem = await screen.findByRole('button', {
      name: /Klebsiella pneumoniae/,
    })
    const otherItem = screen.getByRole('button', { name: /Escherichia coli/ })

    expect(within(priorityItem).getByText('★')).toBeDefined()
    expect(within(priorityItem).getByText('12 genes')).toBeDefined()
    expect(within(priorityItem).getByText('4 plasmid-borne')).toBeDefined()
    expect(within(otherItem).queryByText('★')).toBeNull()
    expect(within(otherItem).getByText('8 genes')).toBeDefined()
    expect(within(otherItem).getByText('1 plasmid-borne')).toBeDefined()
  })

  it('selects an entity exactly once per click', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()
    const item = await screen.findByRole('button', { name: /Klebsiella pneumoniae/ })

    await user.click(item)

    expect(props.onSelectEntity).toHaveBeenCalledExactlyOnceWith(PATHOGENS[0])
  })

  it('uses native Enter and Space button activation', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()
    const item = await screen.findByRole('button', { name: /Klebsiella pneumoniae/ })
    item.focus()

    await user.keyboard('{Enter}')
    expect(props.onSelectEntity).toHaveBeenCalledTimes(1)
    await user.keyboard(' ')

    expect(props.onSelectEntity).toHaveBeenCalledTimes(2)
    expect(props.onSelectEntity).toHaveBeenNthCalledWith(1, PATHOGENS[0])
    expect(props.onSelectEntity).toHaveBeenNthCalledWith(2, PATHOGENS[0])
  })

  it('shows a skeleton loading row while the query is in flight', async () => {
    const request = deferred<BrowseEntity[]>()
    browseQueryMocks.listBrowseEntities.mockReturnValue(request.promise)
    renderPanel()

    expect(screen.getByRole('status').textContent).toContain('Loading pathogens…')
    expect(screen.queryByRole('button', { name: /Klebsiella pneumoniae/ })).toBeNull()

    await act(async () => {
      request.resolve(PATHOGENS)
      await request.promise
    })

    expect(await screen.findByText('Klebsiella pneumoniae')).toBeDefined()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows an inline error banner when loading fails', async () => {
    browseQueryMocks.listBrowseEntities.mockRejectedValue(new Error('database unavailable'))
    renderPanel()

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Unable to load pathogens: database unavailable',
    )
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button', { name: /Klebsiella pneumoniae/ })).toBeNull()
  })

  it('shows an explicit empty state when no entities match', async () => {
    browseQueryMocks.listBrowseEntities.mockResolvedValue([])
    renderPanel()

    expect(await screen.findByText('No matching pathogens.')).toBeDefined()
    expect(screen.getByText('0 matching pathogens')).toBeDefined()
  })

  it('ignores stale responses after the dimension changes', async () => {
    const user = userEvent.setup()
    const pathogenRequest = deferred<BrowseEntity[]>()
    const drugClassRequest = deferred<BrowseEntity[]>()
    browseQueryMocks.listBrowseEntities
      .mockReturnValueOnce(pathogenRequest.promise)
      .mockReturnValueOnce(drugClassRequest.promise)
    renderPanel()

    await user.click(screen.getByRole('button', { name: 'Drug Classes' }))
    await act(async () => {
      drugClassRequest.resolve(DRUG_CLASSES)
      await drugClassRequest.promise
    })
    expect(await screen.findByText('Carbapenem')).toBeDefined()

    await act(async () => {
      pathogenRequest.resolve(PATHOGENS)
      await pathogenRequest.promise
    })

    expect(screen.getByText('Carbapenem')).toBeDefined()
    expect(screen.queryByText('Klebsiella pneumoniae')).toBeNull()
    expect(screen.getByRole('list', { name: 'Browse DrugClass' })).toBeDefined()
  })
})
