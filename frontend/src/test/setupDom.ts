/**
 * Browser stubs required by Needle (NDL) components when running under jsdom.
 *
 * Vitest's global environment stays `node` so the WASM/Relate suites are
 * unaffected. Component tests opt into jsdom with a
 * `// @vitest-environment jsdom` docblock and import this module for its side
 * effects before rendering.
 */

type MediaQueryListener = (event: MediaQueryListEvent) => void

function createMediaQueryList(query: string): MediaQueryList {
  const listeners = new Set<MediaQueryListener>()

  return {
    matches: false,
    media: query,
    onchange: null,
    addListener: (listener: MediaQueryListener | null) => {
      if (listener) listeners.add(listener)
    },
    removeListener: (listener: MediaQueryListener | null) => {
      if (listener) listeners.delete(listener)
    },
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject | null) => {
      if (typeof listener === 'function') listeners.add(listener as MediaQueryListener)
    },
    removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject | null) => {
      if (typeof listener === 'function') listeners.delete(listener as MediaQueryListener)
    },
    dispatchEvent: (event: Event) => {
      listeners.forEach((listener) => listener(event as MediaQueryListEvent))
      return true
    },
  } as MediaQueryList
}

if (typeof window !== 'undefined') {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: createMediaQueryList,
    })
  }

  if (typeof globalThis.ResizeObserver === 'undefined') {
    class ResizeObserverStub implements ResizeObserver {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }

    globalThis.ResizeObserver = ResizeObserverStub
  }

  if (typeof globalThis.IntersectionObserver === 'undefined') {
    class IntersectionObserverStub implements IntersectionObserver {
      readonly root: Element | Document | null = null
      readonly rootMargin: string = ''
      readonly thresholds: ReadonlyArray<number> = []

      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] {
        return []
      }
    }

    globalThis.IntersectionObserver = IntersectionObserverStub
  }

  // jsdom does not implement viewport or element scrolling used by NDL.
  window.scrollTo = () => {}
  Element.prototype.scrollTo = () => {}
  HTMLElement.prototype.scrollIntoView = () => {}
}

export {}
