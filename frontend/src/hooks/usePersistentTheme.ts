import { useCallback, useState } from 'react'
import type { AppTheme } from '../components/TopNavBar'

const THEME_STORAGE_KEY = 'amr-theme'

function getStoredTheme(): AppTheme {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/**
 * Loads the saved theme and persists changes when storage is available. Storage access
 * failures intentionally fall back to light theme or in-memory state without blocking UI.
 */
export function usePersistentTheme() {
  const [theme, setTheme] = useState<AppTheme>(getStoredTheme)

  const changeTheme = useCallback((nextTheme: AppTheme) => {
    setTheme(nextTheme)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    } catch {
      return
    }
  }, [])

  return { theme, changeTheme }
}
