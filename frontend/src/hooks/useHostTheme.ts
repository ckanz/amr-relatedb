import { useEffect, useState } from 'react'
import type { AppTheme } from '../theme'

/**
 * Reads the theme the MCP host applied to the document, or `null` when the
 * host has not announced one.
 *
 * Hosts that supply a theme apply it through the ext-apps SDK as a
 * `data-theme` attribute (or a `dark` class) on the document element. Unlike
 * the SDK's `useDocumentTheme`, this returns `null` instead of defaulting to
 * light, so callers can fall back to the system theme and then dark.
 */
function readHostTheme(): AppTheme | null {
  if (typeof document === 'undefined') {
    return null
  }

  const attribute = document.documentElement.getAttribute('data-theme')
  if (attribute === 'dark' || attribute === 'light') {
    return attribute
  }
  return document.documentElement.classList.contains('dark') ? 'dark' : null
}

/**
 * Tracks the theme applied by the MCP host, re-reading it whenever the host
 * updates the document's theme attribute or class.
 *
 * Returns `null` while no host theme has been applied (or outside a document
 * environment), letting the caller resolve the system theme and a dark
 * fallback in between, exactly like the shared `resolveTheme` rule.
 *
 * @returns The host-applied theme, or `null` when the host has none.
 */
export function useHostTheme(): AppTheme | null {
  const [hostTheme, setHostTheme] = useState<AppTheme | null>(readHostTheme)

  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') {
      return
    }

    const observer = new MutationObserver(() => setHostTheme(readHostTheme()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    })
    return () => observer.disconnect()
  }, [])

  return hostTheme
}
