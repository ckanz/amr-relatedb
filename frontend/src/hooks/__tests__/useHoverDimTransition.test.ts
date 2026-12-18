// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOVER_DIM_OPACITY } from '../../graph/nvlStyling'
import {
  HOVER_DIM_STEPS,
  HOVER_DIM_TRANSITION_MS,
  useHoverDimTransition,
  type HoverDimTransitionOptions,
} from '../useHoverDimTransition'

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const HIGHLIGHT: ReadonlySet<string> = new Set(['a', 'b'])

let previousMatchMedia: typeof window.matchMedia | undefined

function stubReducedMotion(reduce: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) =>
      ({
        matches: query === REDUCED_MOTION_QUERY && reduce,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  })
}

function renderTransition(options: HoverDimTransitionOptions = {}) {
  let renders = 0
  const hook = renderHook(
    ({ ids }: { ids: ReadonlySet<string> | null }) => {
      renders += 1
      return useHoverDimTransition(ids, options)
    },
    { initialProps: { ids: null as ReadonlySet<string> | null } },
  )
  return { ...hook, renders: () => renders }
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  previousMatchMedia = window.matchMedia
  stubReducedMotion(false)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: previousMatchMedia,
  })
})

describe('useHoverDimTransition', () => {
  it('does not re-render on mount when nothing is hovered', () => {
    const { result, renders } = renderTransition()

    advance(HOVER_DIM_TRANSITION_MS)

    expect(renders()).toBe(1)
    expect(result.current).toEqual({ highlightIds: null, dimOpacity: 1 })
  })

  it('eases in and out in a bounded number of renders', () => {
    const { result, rerender, renders } = renderTransition()

    rerender({ ids: HIGHLIGHT })
    advance(HOVER_DIM_TRANSITION_MS / 3)
    expect(result.current.highlightIds).toBe(HIGHLIGHT)
    expect(result.current.dimOpacity).toBeGreaterThan(HOVER_DIM_OPACITY)
    expect(result.current.dimOpacity).toBeLessThan(1)

    advance(HOVER_DIM_TRANSITION_MS)
    expect(result.current).toEqual({ highlightIds: HIGHLIGHT, dimOpacity: HOVER_DIM_OPACITY })
    // Mount + prop change + at most one render per fade level.
    expect(renders()).toBeLessThanOrEqual(2 + HOVER_DIM_STEPS)

    rerender({ ids: null })
    advance(HOVER_DIM_TRANSITION_MS * 2)
    expect(result.current).toEqual({ highlightIds: null, dimOpacity: 1 })
  })

  it('snaps without animation frames when animation is disabled', () => {
    const { result, rerender, renders } = renderTransition({ animate: false })

    rerender({ ids: HIGHLIGHT })
    expect(result.current).toEqual({ highlightIds: HIGHLIGHT, dimOpacity: HOVER_DIM_OPACITY })

    advance(HOVER_DIM_TRANSITION_MS)
    expect(renders()).toBe(2)

    rerender({ ids: null })
    expect(result.current).toEqual({ highlightIds: null, dimOpacity: 1 })
  })

  it('snaps when the user prefers reduced motion', () => {
    stubReducedMotion(true)
    const { result, rerender, renders } = renderTransition()

    rerender({ ids: HIGHLIGHT })
    expect(result.current).toEqual({ highlightIds: HIGHLIGHT, dimOpacity: HOVER_DIM_OPACITY })

    advance(HOVER_DIM_TRANSITION_MS)
    expect(renders()).toBe(2)
  })
})
