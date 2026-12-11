import { useEffect, useState } from 'react'
import type { AppTheme } from '../theme'

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)'

function readSystemTheme(): AppTheme | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null
  }

  return window.matchMedia(DARK_SCHEME_QUERY).matches ? 'dark' : 'light'
}

/**
 * Tracks the operating system color scheme through `prefers-color-scheme`.
 *
 * Subscribes to scheme changes while mounted and returns the current system
 * theme, or `null` when `matchMedia` is unavailable (jsdom, older hosts) so
 * callers can fall back to their default theme instead.
 *
 * @returns The current system theme, or `null` when it cannot be detected.
 */
export function useSystemTheme(): AppTheme | null {
  const [systemTheme, setSystemTheme] = useState<AppTheme | null>(readSystemTheme)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return
    }

    const mediaQuery = window.matchMedia(DARK_SCHEME_QUERY)
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light')
    }

    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  return systemTheme
}
