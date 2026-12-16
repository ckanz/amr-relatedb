import { describe, expect, it } from 'vitest'
import { resolveTheme } from './theme'

describe('resolveTheme', () => {
  it('returns the first defined source in priority order', () => {
    expect(resolveTheme(['dark', 'light'])).toBe('dark')
    expect(resolveTheme(['light', 'dark'])).toBe('light')
    expect(resolveTheme([null, 'light', 'dark'])).toBe('light')
    expect(resolveTheme([undefined, null, 'dark', 'light'])).toBe('dark')
  })

  it('falls back to dark when no source is defined', () => {
    expect(resolveTheme([])).toBe('dark')
    expect(resolveTheme([null])).toBe('dark')
    expect(resolveTheme([undefined, null, undefined])).toBe('dark')
  })

  it('honors a custom fallback', () => {
    expect(resolveTheme([], 'light')).toBe('light')
    expect(resolveTheme([null, undefined], 'light')).toBe('light')
    expect(resolveTheme(['dark'], 'light')).toBe('dark')
  })
})
