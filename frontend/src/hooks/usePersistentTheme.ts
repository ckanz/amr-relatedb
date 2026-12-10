import { useCallback, useState } from 'react'
import { resolveTheme, type AppTheme } from '../theme'
import { useSystemTheme } from './useSystemTheme'

const THEME_STORAGE_KEY = 'amr-theme'

function getStoredTheme(): AppTheme | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY)
    return value === 'dark' || value === 'light' ? value : null
  } catch {
    return null
  }
}

/**
 * Resolves the effective theme from the saved user choice, the system color
 * scheme, and a dark fallback, and persists explicit changes to local storage.
 *
 * While no choice has been saved the app follows live system theme changes.
 * Storage access failures intentionally fall back to in-memory state without
 * blocking the UI.
 */
export function usePersistentTheme() {
  const [storedTheme, setStoredTheme] = useState<AppTheme | null>(getStoredTheme)
  const systemTheme = useSystemTheme()
  const theme = resolveTheme([storedTheme, systemTheme])

  const changeTheme = useCallback((nextTheme: AppTheme) => {
    setStoredTheme(nextTheme)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    } catch {
      return
    }
  }, [])

  return { theme, changeTheme }
}
