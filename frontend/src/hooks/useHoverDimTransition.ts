import { useEffect, useRef, useState } from 'react'
import { HOVER_DIM_OPACITY } from '../graph/nvlStyling'

/** Duration of the hover dim fade in and out, in milliseconds. */
export const HOVER_DIM_TRANSITION_MS = 400

/** Hover highlight as rendered: the highlighted ids and the alpha of everything else. */
export interface HoverDimState {
  /** Ids kept at full opacity, or `null` when nothing is dimmed. */
  highlightIds: ReadonlySet<string> | null
  /** Current alpha for elements outside `highlightIds` (1 = not dimmed). */
  dimOpacity: number
}

const RESTING: HoverDimState = { highlightIds: null, dimOpacity: 1 }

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

/**
 * Eases the hover de-emphasis instead of snapping it. Hovering a node fades everything
 * outside its neighborhood down to {@link HOVER_DIM_OPACITY}; leaving fades back to full
 * opacity while the previous neighborhood stays highlighted, then clears it. Moving
 * straight to another node swaps the highlighted set and keeps the current fade.
 */
export function useHoverDimTransition(
  targetIds: ReadonlySet<string> | null,
  durationMs: number = HOVER_DIM_TRANSITION_MS,
): HoverDimState {
  const [state, setState] = useState<HoverDimState>(RESTING)
  const opacityRef = useRef(1)
  const idsRef = useRef<ReadonlySet<string> | null>(null)

  useEffect(() => {
    const fromOpacity = opacityRef.current
    const toOpacity = targetIds === null ? 1 : HOVER_DIM_OPACITY
    const ids = targetIds ?? idsRef.current
    const start = now()
    // Shorten the fade proportionally when it starts part-way through.
    const distance = Math.abs(toOpacity - fromOpacity) / (1 - HOVER_DIM_OPACITY)
    const duration = Math.max(0, durationMs * Math.min(1, distance))
    let cancel: (() => void) | null = null

    const step = () => {
      const progress = duration === 0 ? 1 : Math.min(1, (now() - start) / duration)
      const opacity = fromOpacity + (toOpacity - fromOpacity) * easeOutCubic(progress)
      const done = progress >= 1
      const nextIds = done && targetIds === null ? null : ids
      opacityRef.current = opacity
      idsRef.current = nextIds
      setState({ highlightIds: nextIds, dimOpacity: done ? toOpacity : opacity })
      cancel = done ? null : scheduleFrame(step)
    }

    cancel = scheduleFrame(step)
    return () => cancel?.()
  }, [targetIds, durationMs])

  return state
}
