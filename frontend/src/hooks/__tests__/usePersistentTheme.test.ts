// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePersistentTheme } from '../usePersistentTheme'
import { installMatchMedia, type MatchMediaMock } from '../../test/matchMediaMock'

let media: MatchMediaMock | null = null

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  media?.restore()
  media = null
})

beforeEach(() => {
  window.localStorage.clear()
})

describe('usePersistentTheme', () => {
  it('loads the stored theme, persists changes, and ignores the system theme', () => {
    media = installMatchMedia(true)
    window.localStorage.setItem('amr-theme', 'dark')
    const { result } = renderHook(() => usePersistentTheme())

    expect(result.current.theme).toBe('dark')
    act(() => result.current.changeTheme('light'))

    expect(result.current.theme).toBe('light')
    expect(window.localStorage.getItem('amr-theme')).toBe('light')
    act(() => media?.setMatches(true))
    expect(result.current.theme).toBe('light')
  })

  it('follows the system theme while no choice is stored', () => {
    media = installMatchMedia(false)
    const { result } = renderHook(() => usePersistentTheme())

    expect(result.current.theme).toBe('light')
    act(() => media?.setMatches(true))
    expect(result.current.theme).toBe('dark')
    expect(window.localStorage.getItem('amr-theme')).toBeNull()
  })

  it('stops following the system theme once a choice is saved', () => {
    media = installMatchMedia(true)
    const { result } = renderHook(() => usePersistentTheme())

    expect(result.current.theme).toBe('dark')
    act(() => result.current.changeTheme('light'))
    act(() => media?.setMatches(true))

    expect(result.current.theme).toBe('light')
  })

  it('falls back to dark when no choice is stored and the system theme is unavailable', () => {
    const { result } = renderHook(() => usePersistentTheme())

    expect(result.current.theme).toBe('dark')
  })

  it('still changes theme when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    const { result } = renderHook(() => usePersistentTheme())

    act(() => result.current.changeTheme('light'))

    expect(result.current.theme).toBe('light')
    expect(window.localStorage.getItem('amr-theme')).toBeNull()
  })
})
