// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useSystemTheme } from '../useSystemTheme'
import { DARK_SCHEME_QUERY, installMatchMedia } from '../../test/matchMediaMock'

afterEach(() => {
  cleanup()
})

describe('useSystemTheme', () => {
  it("reads the initial theme from matchMedia's prefers-color-scheme state", () => {
    const media = installMatchMedia(true)
    const { result } = renderHook(() => useSystemTheme())

    expect(result.current).toBe('dark')
    expect(media.matchMedia).toHaveBeenCalledWith(DARK_SCHEME_QUERY)
    media.restore()
  })

  it('reports light when the system does not prefer dark', () => {
    const media = installMatchMedia(false)
    const { result } = renderHook(() => useSystemTheme())

    expect(result.current).toBe('light')
    media.restore()
  })

  it('updates when the system theme changes', () => {
    const media = installMatchMedia(false)
    const { result } = renderHook(() => useSystemTheme())

    expect(result.current).toBe('light')
    act(() => media.setMatches(true))
    expect(result.current).toBe('dark')
    act(() => media.setMatches(false))
    expect(result.current).toBe('light')
    media.restore()
  })

  it('unsubscribes on unmount', () => {
    const media = installMatchMedia(true)
    const { result, unmount } = renderHook(() => useSystemTheme())

    expect(media.listenerCount()).toBe(1)
    unmount()

    expect(media.listenerCount()).toBe(0)
    act(() => media.setMatches(false))
    expect(result.current).toBe('dark')
    media.restore()
  })

  it('returns null when matchMedia is unavailable', () => {
    const { result } = renderHook(() => useSystemTheme())

    expect(result.current).toBeNull()
  })
})
