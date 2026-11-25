// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deferred } from '../../test/componentTestUtils'
import { useAsyncResource } from '../useAsyncResource'

afterEach(cleanup)

describe('useAsyncResource', () => {
  it('exposes loading and then successful data', async () => {
    const request = deferred<string>()
    const query = vi.fn(() => request.promise)
    const { result } = renderHook(() => useAsyncResource(query, []))

    expect(result.current).toMatchObject({
      status: 'loading',
      data: null,
      isLoading: true,
      error: null,
    })

    await act(async () => {
      request.resolve('loaded')
      await request.promise
    })

    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current).toMatchObject({
      data: 'loaded',
      isLoading: false,
      error: null,
    })
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('exposes an error and clears loading when the query rejects', async () => {
    const query = vi.fn().mockRejectedValue(new Error('query failed'))
    const { result } = renderHook(() => useAsyncResource(query, []))

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current).toMatchObject({
      data: null,
      isLoading: false,
      error: 'query failed',
    })
  })

  it('ignores a response from before the dependencies change', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const query = vi
      .fn<(key: string) => Promise<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const { result, rerender } = renderHook(
      ({ key }) => useAsyncResource(() => query(key), [key]),
      { initialProps: { key: 'first' } },
    )

    rerender({ key: 'second' })
    await act(async () => {
      second.resolve('new value')
      await second.promise
    })
    await waitFor(() => expect(result.current.data).toBe('new value'))

    await act(async () => {
      first.resolve('old value')
      await first.promise
    })

    expect(result.current).toMatchObject({
      status: 'success',
      data: 'new value',
      error: null,
    })
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('invalidates a pending query when the hook unmounts', async () => {
    const request = deferred<string>()
    const query = vi.fn(() => request.promise)
    const { result, unmount } = renderHook(() => useAsyncResource(query, []))

    unmount()
    await act(async () => {
      request.resolve('too late')
      await request.promise
    })

    expect(result.current.status).toBe('loading')
    expect(result.current.data).toBeNull()
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('does not query while disabled and starts when enabled', async () => {
    const query = vi.fn().mockResolvedValue('enabled value')
    const { result, rerender } = renderHook(
      ({ disabled }) => useAsyncResource(query, [], { disabled }),
      { initialProps: { disabled: true } },
    )

    expect(result.current).toMatchObject({
      status: 'idle',
      data: null,
      isLoading: false,
      error: null,
    })
    expect(query).not.toHaveBeenCalled()

    rerender({ disabled: false })
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.data).toBe('enabled value')
    expect(query).toHaveBeenCalledTimes(1)

    rerender({ disabled: true })
    await waitFor(() => expect(result.current.status).toBe('idle'))
    expect(result.current.data).toBeNull()
    expect(query).toHaveBeenCalledTimes(1)
  })
})
