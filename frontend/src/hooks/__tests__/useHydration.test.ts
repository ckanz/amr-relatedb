// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onEngineReset } from '../../db/relateClient'
import { hydrateDatabase, loadSeed } from '../../db/seedLoader'
import {
  beginHydration,
  completeHydration,
  markSeedFetchEnd,
  markSeedFetchStart,
} from '../../hydrationTiming'
import { deferred } from '../../test/componentTestUtils'
import type { AmrSeed } from '../../types/amr'
import { useHydration } from '../useHydration'

vi.mock('../../db/relateClient', () => ({ onEngineReset: vi.fn() }))
vi.mock('../../db/seedLoader', () => ({ hydrateDatabase: vi.fn(), loadSeed: vi.fn() }))
vi.mock('../../hydrationTiming', () => ({
  beginHydration: vi.fn(),
  completeHydration: vi.fn(),
  markSeedFetchEnd: vi.fn(),
  markSeedFetchStart: vi.fn(),
}))

const SEED: AmrSeed = {
  metadata: {
    cardVersion: 'test',
    prevalenceVersion: 'test',
    retrievedAt: '2026-01-01',
    priorityPathogens: [],
    counts: {
      pathogens: 0,
      genes: 0,
      drugClasses: 0,
      mechanisms: 0,
      harbors: 0,
      confersResistance: 0,
      usesMechanism: 0,
    },
    skippedPrevalenceAccessions: [],
  },
  pathogens: [],
  genes: [],
  drugClasses: [],
  mechanisms: [],
  harbors: [],
  confersResistance: [],
  usesMechanism: [],
}

let engineResetCallback: (() => void) | null = null

afterEach(cleanup)

beforeEach(() => {
  vi.clearAllMocks()
  engineResetCallback = null
  vi.mocked(loadSeed).mockResolvedValue(SEED)
  vi.mocked(hydrateDatabase).mockResolvedValue(undefined)
  vi.mocked(onEngineReset).mockImplementation((callback) => {
    engineResetCallback = callback
    return vi.fn()
  })
})

describe('useHydration', () => {
  it('loads the seed, reports progress, and becomes ready', async () => {
    vi.mocked(hydrateDatabase).mockImplementation(async (_seed, onProgress) => {
      onProgress?.('Loading genes…', 50)
    })
    const { result } = renderHook(() => useHydration())

    expect(result.current).toMatchObject({
      status: 'loading',
      progress: { stage: 'Loading CARD data…', pct: 0 },
      error: null,
    })
    await waitFor(() => expect(result.current.status).toBe('ready'))

    expect(result.current.progress).toEqual({ stage: 'Loading genes…', pct: 50 })
    expect(loadSeed).toHaveBeenCalledTimes(1)
    expect(hydrateDatabase).toHaveBeenCalledWith(SEED, expect.any(Function))
    expect(markSeedFetchStart).toHaveBeenCalledTimes(1)
    expect(markSeedFetchEnd).toHaveBeenCalledTimes(1)
    expect(beginHydration).toHaveBeenCalledTimes(1)
    expect(completeHydration).toHaveBeenCalledTimes(1)
  })

  it('exposes hydration failures and retries with the cached seed', async () => {
    vi.mocked(hydrateDatabase)
      .mockRejectedValueOnce(new Error('setup failed'))
      .mockResolvedValueOnce(undefined)
    const { result } = renderHook(() => useHydration())

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error?.message).toBe('setup failed')

    act(() => result.current.startHydration())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    expect(result.current.error).toBeNull()
    expect(loadSeed).toHaveBeenCalledTimes(1)
    expect(hydrateDatabase).toHaveBeenCalledTimes(2)
  })

  it('ignores a stale hydration after an engine reset', async () => {
    const firstHydration = deferred<void>()
    const secondHydration = deferred<void>()
    vi.mocked(hydrateDatabase)
      .mockReturnValueOnce(firstHydration.promise)
      .mockReturnValueOnce(secondHydration.promise)
    const { result } = renderHook(() => useHydration())
    await waitFor(() => expect(hydrateDatabase).toHaveBeenCalledTimes(1))

    act(() => engineResetCallback?.())
    await waitFor(() => expect(hydrateDatabase).toHaveBeenCalledTimes(2))
    await act(async () => {
      secondHydration.resolve()
      await secondHydration.promise
    })
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => {
      firstHydration.reject(new Error('stale failure'))
      await firstHydration.promise.catch(() => {})
    })

    expect(result.current).toMatchObject({ status: 'ready', error: null })
    expect(completeHydration).toHaveBeenCalledTimes(1)
  })
})
