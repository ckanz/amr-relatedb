/**
 * Controllable `window.matchMedia` stub for hook and component tests.
 *
 * jsdom does not implement `matchMedia`. This helper installs a stub for the
 * `prefers-color-scheme: dark` query whose match state and `change` events
 * tests can drive explicitly, and which restores whatever was installed
 * before (nothing, or the generic stub from `setupDom`).
 */
import { vi } from 'vitest'

export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)'

type ChangeListener = (event: MediaQueryListEvent) => void

export interface MatchMediaMock {
  /** The installed `window.matchMedia` spy. */
  matchMedia: (query: string) => MediaQueryList
  /** Updates the reported match state and notifies subscribed `change` listeners. */
  setMatches: (matches: boolean) => void
  /** Number of currently subscribed `change` listeners. */
  listenerCount: () => number
  /** Restores the `matchMedia` implementation that was installed before this mock. */
  restore: () => void
}

/** Installs a `matchMedia` stub reporting `initialMatches` for the dark scheme query. */
export function installMatchMedia(initialMatches: boolean): MatchMediaMock {  const previous = typeof window.matchMedia === 'function' ? window.matchMedia : undefined
  const listeners = new Set<ChangeListener>()
  let currentMatches = initialMatches
  const mediaQuery = {
    get matches() {
      return currentMatches
    },
    media: DARK_SCHEME_QUERY,
    onchange: null,
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject | null) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.add(listener as ChangeListener)
      }
    },
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject | null) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.delete(listener as ChangeListener)
      }
    },
    addListener: (listener: ChangeListener | null) => {
      if (listener) listeners.add(listener)
    },
    removeListener: (listener: ChangeListener | null) => {
      if (listener) listeners.delete(listener)
    },
    dispatchEvent: () => true,
  } as MediaQueryList

  const matchMedia = vi.fn((query: string): MediaQueryList => {
    if (query !== DARK_SCHEME_QUERY) {
      throw new Error(`Unexpected media query: ${query}`)
    }
    return mediaQuery
  })

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: matchMedia,
  })

  return {
    matchMedia,
    setMatches: (matches: boolean) => {
      currentMatches = matches
      const event = { matches, media: DARK_SCHEME_QUERY } as MediaQueryListEvent
      listeners.forEach((listener) => listener(event))
    },
    listenerCount: () => listeners.size,
    restore: () => {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: previous,
      })
    },
  }
}

/**
 * Makes `window.matchMedia` unavailable, as in jsdom without the `setupDom` stub.
 *
 * @returns A function restoring the previous `matchMedia` implementation.
 */
export function removeMatchMedia(): () => void {
  const previous = typeof window.matchMedia === 'function' ? window.matchMedia : undefined
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: undefined,
  })

  return () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: previous,
    })
  }
}
