// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePersistentTheme } from '../usePersistentTheme'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(() => {
  window.localStorage.clear()
})

describe('usePersistentTheme', () => {
  it('loads the stored theme and persists changes', () => {
    window.localStorage.setItem('amr-theme', 'dark')
    const { result } = renderHook(() => usePersistentTheme())

    expect(result.current.theme).toBe('dark')
    act(() => result.current.changeTheme('light'))

    expect(result.current.theme).toBe('light')
    expect(window.localStorage.getItem('amr-theme')).toBe('light')
  })

  it('defaults to light when no dark preference is stored', () => {
    const { result } = renderHook(() => usePersistentTheme())

    expect(result.current.theme).toBe('light')
  })

  it('still changes theme when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    const { result } = renderHook(() => usePersistentTheme())

    act(() => result.current.changeTheme('dark'))

    expect(result.current.theme).toBe('dark')
  })
})
