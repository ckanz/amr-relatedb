import { useEffect, useRef, useState } from 'react'
import { HOVER_DIM_OPACITY } from '../graph/nvlStyling'
import { usePrefersReducedMotion } from './usePrefersReducedMotion'

/** Duration of the hover dim fade in and out, in milliseconds. */
export const HOVER_DIM_TRANSITION_MS = 400

/**
 * Opacity levels a full fade passes through. Each level re-styles every dimmed node and
 * relationship, so animation frames only re-render when the level changes.
 */
export const HOVER_DIM_STEPS = 8

/** Visible nodes plus relationships above which the hover dim snaps instead of easing. */
export const HOVER_DIM_ANIMATION_MAX_ELEMENTS = 1000

/** Hover highlight as rendered: the highlighted ids and the alpha of everything else. */
export interface HoverDimState {
  /** Ids kept at full opacity, or `null` when nothing is dimmed. */
  highlightIds: ReadonlySet<string> | null
  /** Current alpha for elements outside `highlightIds` (1 = not dimmed). */
  dimOpacity: number
}

/** Options for {@link useHoverDimTransition}. */
export interface HoverDimTransitionOptions {
  /** Fade duration in milliseconds. */
  durationMs?: number
  /** `false` snaps between states, e.g. for graphs too large to re-style every frame. */
  animate?: boolean
}

const RESTING: HoverDimState = { highlightIds: null, dimOpacity: 1 }

const DIM_RANGE = 1 - HOVER_DIM_OPACITY

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function scheduleFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const handle = requestAnimationFrame(callback)
    return () => cancelAnimationFrame(handle)
  }
  const handle = setTimeout(callback, 16)
  return () => clearTimeout(handle)
}

/** Rounds an opacity to the nearest of the {@link HOVER_DIM_STEPS} fade levels. */
function quantizeOpacity(opacity: number): number {
  const level = Math.round(((opacity - HOVER_DIM_OPACITY) / DIM_RANGE) * HOVER_DIM_STEPS)
  if (level >= HOVER_DIM_STEPS) {
    return 1
  }
  if (level <= 0) {
    return HOVER_DIM_OPACITY
  }
  return HOVER_DIM_OPACITY + (DIM_RANGE * level) / HOVER_DIM_STEPS
}

/** At full opacity the highlighted ids change nothing on screen, so drop them. */
function normalize(state: HoverDimState): HoverDimState {
  return state.dimOpacity >= 1 ? RESTING : state
}

function sameState(a: HoverDimState, b: HoverDimState): boolean {
  return a.highlightIds === b.highlightIds && a.dimOpacity === b.dimOpacity
}

/**
 * Eases the hover de-emphasis instead of snapping it. Hovering a node fades everything
 * outside its neighborhood down to {@link HOVER_DIM_OPACITY}; leaving fades back to full
 * opacity while the previous neighborhood stays highlighted, then clears it. Moving
 * straight to another node swaps the highlighted set and keeps the current fade.
 *
 * The fade re-renders only when its opacity reaches a new {@link HOVER_DIM_STEPS} level,
 * and snaps when `animate` is `false` or the user prefers reduced motion.
 */
export function useHoverDimTransition(
  targetIds: ReadonlySet<string> | null,
  { durationMs = HOVER_DIM_TRANSITION_MS, animate = true }: HoverDimTransitionOptions = {},
): HoverDimState {
  const prefersReducedMotion = usePrefersReducedMotion()
  const shouldAnimate = animate && !prefersReducedMotion && durationMs > 0
  const [state, setState] = useState<HoverDimState>(RESTING)
  // Exact opacity and highlighted ids on screen, so a fade can resume part-way through.
  const opacityRef = useRef(1)
  const idsRef = useRef<ReadonlySet<string> | null>(null)
  // The last state handed to React; frames that would not change it skip the render.
  const committedRef = useRef<HoverDimState>(RESTING)

  useEffect(() => {
    const toOpacity = targetIds === null ? 1 : HOVER_DIM_OPACITY
    if (!shouldAnimate) {
      // The snapped state is derived during render; keep the refs in step so a later
      // animated fade starts from what is on screen.
      opacityRef.current = toOpacity
      idsRef.current = targetIds
      return
    }

    const fromOpacity = opacityRef.current
    const target = normalize({ highlightIds: targetIds, dimOpacity: toOpacity })
    if (fromOpacity === toOpacity && sameState(committedRef.current, target)) {
      // Already showing the target, e.g. on mount.
      return
    }

    const ids = targetIds ?? idsRef.current
    const start = now()
    // Shorten the fade proportionally when it starts part-way through.
    const distance = Math.abs(toOpacity - fromOpacity) / DIM_RANGE
    const duration = durationMs * Math.min(1, distance)
    let cancel: (() => void) | null = null

    const step = () => {
      const progress = duration === 0 ? 1 : Math.min(1, (now() - start) / duration)
      const done = progress >= 1
      const opacity = done
        ? toOpacity
        : fromOpacity + (toOpacity - fromOpacity) * easeOutCubic(progress)
      const nextIds = done ? targetIds : ids
      opacityRef.current = opacity
      idsRef.current = nextIds
      const next = normalize({
        highlightIds: nextIds,
        dimOpacity: done ? toOpacity : quantizeOpacity(opacity),
      })
      if (!sameState(committedRef.current, next)) {
        committedRef.current = next
        setState(next)
      }
      cancel = done ? null : scheduleFrame(step)
    }

    cancel = scheduleFrame(step)
    return () => cancel?.()
  }, [targetIds, durationMs, shouldAnimate])

  if (!shouldAnimate) {
    return targetIds === null ? RESTING : { highlightIds: targetIds, dimOpacity: HOVER_DIM_OPACITY }
  }
  return state
}
