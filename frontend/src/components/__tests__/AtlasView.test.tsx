// @vitest-environment jsdom
import '../../test/setupDom'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getAtlasDimensionCounts,
  getAtlasDirectory,
  type AtlasDimension,
  type AtlasDirectoryPage,
  type AtlasHubSummary,
} from '../../db/atlasQueries'
import { DEFAULT_QUERY_FILTERS, type QueryFilters } from '../../types/amr'
import type { AtlasCardProps } from '../AtlasCard'
import { AtlasView, type AtlasViewProps } from '../AtlasView'

vi.mock('../../db/atlasQueries', () => ({
  getAtlasDimensionCounts: vi.fn(),
  getAtlasDirectory: vi.fn(),
}))

vi.mock('../AtlasCard', () => ({
  AtlasCard: ({ summary, onSelectHub }: AtlasCardProps) => (
    <button type="button" data-testid="atlas-card" onClick={() => onSelectHub(summary)}>
      {summary.name}
    </button>
  ),
}))

const FILTERS: QueryFilters = { ...DEFAULT_QUERY_FILTERS }
const COUNTS = { Pathogen: 26, DrugClass: 9, Mechanism: 5 }

function makeHub(index: number, label: AtlasDimension = 'Pathogen'): AtlasHubSummary {
  return {
    id: `${label.toLowerCase()}_${index}`,
    name: `Hub ${String(index).padStart(2, '0')}`,
    label,
    isPriority: label === 'Pathogen' && index % 2 === 0,
    geneCount: 100 - index,
    plasmidBorneCount: index,
    plasmidSharePct: 10.5,
  }
}

const ALL_HUBS = Array.from({ length: 26 }, (_, index) => makeHub(index + 1))

function page(
  items: AtlasHubSummary[],
  overrides: Partial<AtlasDirectoryPage> = {},
): AtlasDirectoryPage {
  return {
    items,
    totalCount: items.length,
    page: 1,
    pageSize: 12,
    totalPages: items.length === 0 ? 0 : 1,
    ...overrides,
  }
}

function deferred<Value>() {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function renderAtlas(overrides: Partial<AtlasViewProps> = {}) {
  return render(
    <AtlasView filters={FILTERS} isReady onSelectHub={vi.fn()} {...overrides} />,
  )
}

async function chooseOption(user: UserEvent, label: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(await screen.findByRole('option', { name: option }))
}

function lastDirectoryOptions() {
  const calls = vi.mocked(getAtlasDirectory).mock.calls
  return calls[calls.length - 1]?.[2]
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

beforeEach(() => {
  vi.mocked(getAtlasDimensionCounts).mockReset().mockResolvedValue(COUNTS)
  vi.mocked(getAtlasDirectory)
    .mockReset()
    .mockImplementation(async (dimension, _filters, options = {}) => {
      const filterText = options.filterText ?? ''
      const matching = ALL_HUBS.filter((hub) =>
        hub.name.toLowerCase().includes(filterText.toLowerCase()),
      ).map((hub) =>
        dimension === 'Pathogen'
          ? hub
          : { ...hub, id: `${dimension.toLowerCase()}_${hub.name}`, label: dimension },
      )
      const pageSize = options.pageSize ?? 12
      const totalPages = Math.ceil(matching.length / pageSize)
      const requestedPage = options.page ?? 1
      const currentPage = totalPages === 0 ? 1 : Math.min(requestedPage, totalPages)
      const offset = (currentPage - 1) * pageSize

      return {
        items: matching.slice(offset, offset + pageSize),
        totalCount: matching.length,
        page: currentPage,
        pageSize,
        totalPages,
      }
    })
})

describe('AtlasView', () => {
  it('loads Pathogens by default with count badges and one directory query', async () => {
    renderAtlas()

    await screen.findByText('Hub 01')

    expect(getAtlasDirectory).toHaveBeenCalledTimes(1)
    expect(getAtlasDirectory).toHaveBeenCalledWith('Pathogen', FILTERS, {
      sortBy: 'geneCount',
      page: 1,
      pageSize: 12,
      filterText: '',
    })
    expect(getAtlasDimensionCounts).toHaveBeenCalledTimes(1)
    expect(getAtlasDimensionCounts).toHaveBeenCalledWith(FILTERS)

    const pathogenTab = screen.getByRole('tab', { name: /Pathogens/ })
    expect(pathogenTab.getAttribute('aria-selected')).toBe('true')
    expect(within(pathogenTab).getByText('26')).toBeDefined()
    expect(within(screen.getByRole('tab', { name: /Drug Classes/ })).getByText('9')).toBeDefined()
    expect(within(screen.getByRole('tab', { name: /Mechanisms/ })).getByText('5')).toBeDefined()
    expect(screen.getAllByTestId('atlas-card')).toHaveLength(12)
  })

  it('switches dimensions and passes the selected dimension to the directory query', async () => {
    const user = userEvent.setup()
    renderAtlas()
    await screen.findByText('Hub 01')

    await user.click(screen.getByRole('tab', { name: /Drug Classes/ }))
    await waitFor(() => expect(lastDirectoryOptions()?.page).toBe(1))
    expect(getAtlasDirectory).toHaveBeenLastCalledWith('DrugClass', FILTERS, {
      sortBy: 'geneCount',
      page: 1,
      pageSize: 12,
      filterText: '',
    })
    expect(screen.getByRole('tab', { name: /Drug Classes/ }).getAttribute('aria-selected')).toBe(
      'true',
    )

    await user.click(screen.getByRole('tab', { name: /Mechanisms/ }))
    await waitFor(() =>
      expect(vi.mocked(getAtlasDirectory).mock.calls.at(-1)?.[0]).toBe('Mechanism'),
    )
    expect(getAtlasDimensionCounts).toHaveBeenCalledTimes(1)
  })

  it('maps both alternate sort choices to their query sort keys', async () => {
    const user = userEvent.setup()
    renderAtlas()
    await screen.findByText('Hub 01')

    await chooseOption(user, 'Sort by', 'Most plasmid-borne')
    await waitFor(() => expect(lastDirectoryOptions()?.sortBy).toBe('plasmidCount'))

    await chooseOption(user, 'Sort by', 'Name (A–Z)')
    await waitFor(() => expect(lastDirectoryOptions()?.sortBy).toBe('name'))
    expect(getAtlasDirectory).toHaveBeenCalledTimes(3)
  })

  it('debounces and trims the quick filter, resets the page, and restores results on clear', async () => {
    const user = userEvent.setup()
    renderAtlas()
    await screen.findByText('Hub 01')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('Hub 13')
    expect(getAtlasDirectory).toHaveBeenCalledTimes(2)

    vi.useFakeTimers()
    const input = screen.getByRole('textbox', { name: 'Filter hub names' })
    fireEvent.change(input, { target: { value: '  hub 02  ' } })

    act(() => vi.advanceTimersByTime(199))
    expect(getAtlasDirectory).toHaveBeenCalledTimes(2)

    await act(async () => {
      vi.advanceTimersByTime(1)
      await Promise.resolve()
    })
    expect(getAtlasDirectory).toHaveBeenCalledTimes(3)
    expect(lastDirectoryOptions()).toEqual({
      sortBy: 'geneCount',
      page: 1,
      pageSize: 12,
      filterText: 'hub 02',
    })

    fireEvent.change(input, { target: { value: '' } })
    await act(async () => {
      vi.advanceTimersByTime(200)
      await Promise.resolve()
    })
    expect(getAtlasDirectory).toHaveBeenCalledTimes(4)
    expect(lastDirectoryOptions()).toMatchObject({ page: 1, filterText: '' })
  })

  it('paginates exactly the current cards and updates range text and button states', async () => {
    const user = userEvent.setup()
    renderAtlas()
    await screen.findByText('Hub 01')

    expect(screen.queryByText('Hub 13')).toBeNull()
    expect(screen.getByText('Showing 1–12 of 26')).toBeDefined()
    expect(screen.getByText('Page 1 of 3')).toBeDefined()
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(
      true,
    )

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('Hub 13')
    expect(screen.getAllByTestId('atlas-card')).toHaveLength(12)
    expect(screen.queryByText('Hub 12')).toBeNull()
    expect(screen.queryByText('Hub 25')).toBeNull()
    expect(screen.getByText('Showing 13–24 of 26')).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('Hub 25')
    expect(screen.getAllByTestId('atlas-card')).toHaveLength(2)
    expect(screen.getByText('Showing 25–26 of 26')).toBeDefined()
    expect(screen.getByText('Page 3 of 3')).toBeDefined()
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await screen.findByText('Hub 13')
    expect(screen.getByText('Page 2 of 3')).toBeDefined()
  })

  it('uses the clamped page returned by the directory without another query', async () => {
    const user = userEvent.setup()
    renderAtlas()
    await screen.findByText('Hub 01')

    vi.mocked(getAtlasDirectory).mockImplementationOnce(async () =>
      page([makeHub(99)], { totalCount: 1, page: 1, totalPages: 1 }),
    )
    await user.click(screen.getByRole('button', { name: 'Next' }))

    await screen.findByText('Hub 99')
    expect(screen.getByText('Page 1 of 1')).toBeDefined()
    expect(screen.getByText('Showing 1–1 of 1')).toBeDefined()
    expect(getAtlasDirectory).toHaveBeenCalledTimes(2)
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('resets to page one when sort, dimension, or page size changes', async () => {
    const user = userEvent.setup()
    renderAtlas()
    await screen.findByText('Hub 01')

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('Hub 13')
    await chooseOption(user, 'Sort by', 'Most plasmid-borne')
    await waitFor(() =>
      expect(lastDirectoryOptions()).toMatchObject({ sortBy: 'plasmidCount', page: 1 }),
    )

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastDirectoryOptions()?.page).toBe(2))
    await user.click(screen.getByRole('tab', { name: /Drug Classes/ }))
    await waitFor(() =>
      expect(vi.mocked(getAtlasDirectory).mock.calls.at(-1)?.[0]).toBe('DrugClass'),
    )
    expect(lastDirectoryOptions()?.page).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastDirectoryOptions()?.page).toBe(2))
    await chooseOption(user, 'Per page', '24 per page')
    await waitFor(() =>
      expect(lastDirectoryOptions()).toMatchObject({ page: 1, pageSize: 24 }),
    )
    await screen.findByText('Hub 24')
    expect(screen.getAllByTestId('atlas-card')).toHaveLength(24)
    expect(screen.getByText('Showing 1–24 of 26')).toBeDefined()
  })

  it('resets and re-queries once for changed filter values but not equal filter objects', async () => {
    const user = userEvent.setup()
    const onSelectHub = vi.fn()
    const { rerender } = renderAtlas({ onSelectHub })
    await screen.findByText('Hub 01')

    rerender(<AtlasView filters={{ ...FILTERS }} isReady onSelectHub={onSelectHub} />)
    expect(getAtlasDirectory).toHaveBeenCalledTimes(1)
    expect(getAtlasDimensionCounts).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('Hub 13')
    const changedFilters = { ...FILTERS, minPrevalence: 5 }
    rerender(<AtlasView filters={changedFilters} isReady onSelectHub={onSelectHub} />)

    await waitFor(() => expect(getAtlasDirectory).toHaveBeenCalledTimes(3))
    expect(getAtlasDirectory).toHaveBeenLastCalledWith('Pathogen', changedFilters, {
      sortBy: 'geneCount',
      page: 1,
      pageSize: 12,
      filterText: '',
    })
    expect(getAtlasDimensionCounts).toHaveBeenCalledTimes(2)
    expect(getAtlasDimensionCounts).toHaveBeenLastCalledWith(changedFilters)
  })

  it('shows an empty state and zero range when no hubs match', async () => {
    vi.mocked(getAtlasDirectory).mockResolvedValue(page([]))
    renderAtlas()

    await screen.findByText('No hubs found')
    expect(screen.getByText(/No hubs match the current filters or search/)).toBeDefined()
    expect(screen.queryByTestId('atlas-card')).toBeNull()
    expect(screen.getByText('Showing 0–0 of 0')).toBeDefined()
    expect(screen.getByText('Page 1 of 0')).toBeDefined()
  })

  it('shows a loading skeleton grid while the directory is in flight', () => {
    vi.mocked(getAtlasDirectory).mockReturnValue(new Promise(() => {}))
    renderAtlas()

    expect(screen.getByRole('status', { name: 'Loading Atlas hubs' })).toBeDefined()
    expect(screen.queryByTestId('atlas-card')).toBeNull()
    expect(getAtlasDirectory).toHaveBeenCalledTimes(1)
  })

  it('disables the view and issues no queries until ready', () => {
    renderAtlas({ isReady: false })

    expect(screen.getByRole('status').textContent).toContain('Preparing the Atlas')
    expect((screen.getByRole('textbox', { name: 'Filter hub names' }) as HTMLInputElement).disabled).toBe(
      true,
    )
    expect((screen.getByRole('combobox', { name: 'Sort by' }) as HTMLInputElement).disabled).toBe(
      true,
    )
    expect(screen.getByRole('tab', { name: /Pathogens/ }).getAttribute('aria-disabled')).toBe(
      'true',
    )
    expect(getAtlasDirectory).not.toHaveBeenCalled()
    expect(getAtlasDimensionCounts).not.toHaveBeenCalled()
  })

  it('ignores stale directory responses', async () => {
    const first = deferred<AtlasDirectoryPage>()
    const second = deferred<AtlasDirectoryPage>()
    vi.mocked(getAtlasDirectory)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const onSelectHub = vi.fn()
    const { rerender } = renderAtlas({ onSelectHub })

    rerender(
      <AtlasView
        filters={{ ...FILTERS, includeStrictVariants: true }}
        isReady
        onSelectHub={onSelectHub}
      />,
    )
    await act(async () => {
      second.resolve(page([makeHub(99)]))
      await second.promise
    })
    await screen.findByText('Hub 99')

    await act(async () => {
      first.resolve(page([makeHub(1)]))
      await first.promise
    })
    expect(screen.getByText('Hub 99')).toBeDefined()
    expect(screen.queryByText('Hub 01')).toBeNull()
  })

  it('propagates the selected summary from a card', async () => {
    const user = userEvent.setup()
    const onSelectHub = vi.fn()
    renderAtlas({ onSelectHub })
    const card = await screen.findByRole('button', { name: 'Hub 01' })

    await user.click(card)

    expect(onSelectHub).toHaveBeenCalledTimes(1)
    expect(onSelectHub).toHaveBeenCalledWith(
      expect.objectContaining({ id: ALL_HUBS[0]?.id, name: 'Hub 01', label: 'Pathogen' }),
    )
  })
})
