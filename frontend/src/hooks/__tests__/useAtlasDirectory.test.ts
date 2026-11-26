// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getAtlasDimensionCounts,
  getAtlasDirectory,
  type AtlasDirectoryPage,
  type AtlasHubSummary,
} from '../../db/atlasQueries'
import { deferred, makeDefaultFilters } from '../../test/componentTestUtils'
import { useAtlasDirectory } from '../useAtlasDirectory'

vi.mock('../../db/atlasQueries', () => ({
  getAtlasDimensionCounts: vi.fn(),
  getAtlasDirectory: vi.fn(),
}))

const FILTERS = makeDefaultFilters()
const COUNTS = { Pathogen: 26, DrugClass: 9, Mechanism: 5 }

function makeHub(id: string): AtlasHubSummary {
  return {
    id,
    name: `Hub ${id}`,
    label: 'Pathogen',
    isPriority: false,
    geneCount: 1,
    plasmidBorneCount: 0,
    plasmidSharePct: 0,
  }
}

function makePage(overrides: Partial<AtlasDirectoryPage> = {}): AtlasDirectoryPage {
  return {
    items: [makeHub('one')],
    totalCount: 1,
    page: 1,
    pageSize: 12,
    totalPages: 1,
    ...overrides,
  }
}

afterEach(cleanup)

beforeEach(() => {
  vi.mocked(getAtlasDimensionCounts).mockReset().mockResolvedValue(COUNTS)
  vi.mocked(getAtlasDirectory).mockReset().mockResolvedValue(makePage())
})

describe('useAtlasDirectory', () => {
  it('ignores stale directory and dimension-count responses after filters change', async () => {
    const firstDirectory = deferred<AtlasDirectoryPage>()
    const secondDirectory = deferred<AtlasDirectoryPage>()
    const firstCounts = deferred<typeof COUNTS>()
    const secondCounts = deferred<typeof COUNTS>()
    vi.mocked(getAtlasDirectory)
      .mockReturnValueOnce(firstDirectory.promise)
      .mockReturnValueOnce(secondDirectory.promise)
    vi.mocked(getAtlasDimensionCounts)
      .mockReturnValueOnce(firstCounts.promise)
      .mockReturnValueOnce(secondCounts.promise)
    const { result, rerender } = renderHook(
      ({ filters }) => useAtlasDirectory({ filters, isReady: true }),
      { initialProps: { filters: FILTERS } },
    )

    rerender({ filters: { ...FILTERS, includeStrictVariants: true } })
    const currentDirectory = makePage({ items: [makeHub('current')] })
    const currentCounts = { Pathogen: 2, DrugClass: 3, Mechanism: 4 }
    await act(async () => {
      secondDirectory.resolve(currentDirectory)
      secondCounts.resolve(currentCounts)
      await Promise.all([secondDirectory.promise, secondCounts.promise])
    })
    await waitFor(() => expect(result.current.counts).toEqual(currentCounts))

    await act(async () => {
      firstDirectory.resolve(makePage({ items: [makeHub('stale')] }))
      firstCounts.resolve(COUNTS)
      await Promise.all([firstDirectory.promise, firstCounts.promise])
    })

    expect(result.current.directory).toEqual(currentDirectory)
    expect(result.current.counts).toEqual(currentCounts)
    expect(result.current.directoryError).toBeNull()
  })

  it('uses the server-clamped page without issuing another directory request', async () => {
    vi.mocked(getAtlasDirectory)
      .mockResolvedValueOnce(makePage({ totalCount: 26, totalPages: 3 }))
      .mockResolvedValueOnce(makePage({ items: [makeHub('clamped')] }))
    const { result } = renderHook(() => useAtlasDirectory({ filters: FILTERS, isReady: true }))
    await waitFor(() => expect(result.current.directory).not.toBeNull())

    act(() => result.current.goToPage(2))

    await waitFor(() => expect(result.current.directory?.items[0]?.id).toBe('clamped'))
    expect(result.current.currentPage).toBe(1)
    expect(result.current.totalPages).toBe(1)
    expect(getAtlasDirectory).toHaveBeenCalledTimes(2)
  })

  it('resets the requested page when directory options change', async () => {
    vi.mocked(getAtlasDirectory).mockImplementation(async (_dimension, _filters, options) =>
      makePage({ page: options?.page ?? 1, totalCount: 26, totalPages: 3 }),
    )
    const { result } = renderHook(() => useAtlasDirectory({ filters: FILTERS, isReady: true }))
    await waitFor(() => expect(result.current.directory).not.toBeNull())

    act(() => result.current.goToPage(2))
    await waitFor(() => expect(result.current.currentPage).toBe(2))
    act(() => result.current.setSortBy('name'))

    await waitFor(() => expect(result.current.currentPage).toBe(1))
    expect(vi.mocked(getAtlasDirectory).mock.calls.at(-1)?.[2]).toMatchObject({
      sortBy: 'name',
      page: 1,
    })
  })

  it('exposes directory errors and hides counts when either request fails', async () => {
    vi.mocked(getAtlasDirectory).mockRejectedValue(new Error('directory unavailable'))
    vi.mocked(getAtlasDimensionCounts).mockRejectedValue(new Error('counts unavailable'))
    const { result } = renderHook(() => useAtlasDirectory({ filters: FILTERS, isReady: true }))

    await waitFor(() => expect(result.current.directoryError).toBe('directory unavailable'))
    expect(result.current).toMatchObject({
      directory: null,
      counts: null,
      isLoading: false,
    })
  })
})
