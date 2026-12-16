/**
 * Frame scheduler for backdrop repaints.
 *
 * Every repaint trigger in the graph canvas (mouse pan/zoom callbacks, layout
 * steps, toolbar zoom transitions) funnels through one scheduler so the mural
 * paints at most once per animation frame:
 *
 * - {@link RepaintScheduler.request} coalesces any number of repaint requests
 *   within one frame into a single paint, using the most recent explicit
 *   viewport when one was given (mouse callbacks report the final viewport
 *   before NVL commits it on its own next frame).
 * - {@link RepaintScheduler.startContinuous} keeps a requestAnimationFrame loop
 *   alive while at least one reason (e.g. `'zoom-transition'`, `'layout'`) is
 *   active, reading the live viewport every frame so animated fits and zooms
 *   are followed frame by frame instead of jumping at the end.
 *
 * The scheduler is deliberately framework-free: it never touches React state
 * and is disposed by the owning component on unmount, which cancels all
 * pending frames so nothing paints after the canvas is gone.
 */

/** Frame handle returned by `requestAnimationFrame`-style schedulers. */
type FrameHandle = number

/** Injects one frame; defaults to `requestAnimationFrame` (or `setTimeout` as a last resort). */
export type FrameScheduler = (callback: () => void) => FrameHandle

/** Cancels a frame scheduled by {@link FrameScheduler}; defaults to `cancelAnimationFrame`. */
export type FrameCanceller = (handle: FrameHandle) => void

/** Imperative repaint scheduler handle owned by the graph canvas. */
export interface RepaintScheduler<Viewport> {
  /**
   * Schedules a repaint on the next animation frame. Any number of requests
   * within the same frame coalesce into one paint; when an explicit viewport
   * is given, the most recent one wins and is used for that paint.
   */
  request(viewport?: Viewport): void
  /**
   * Keeps the repaint loop alive: the backdrop paints once per animation frame,
   * reading the live viewport, while at least one reason is active.
   */
  startContinuous(reason: string): void
  /** Removes a continuous reason; the loop stops once no reasons remain. */
  stopContinuous(reason: string): void
  /** Whether the given continuous reason is currently active. */
  isContinuous(reason: string): boolean
  /** Cancels every pending frame; no paint happens after this is called. */
  dispose(): void
}

/** Configuration for {@link createRepaintScheduler}. */
export interface RepaintSchedulerConfig<Viewport> {
  /** Paints exactly one frame with the resolved viewport (live when no override was requested). */
  paint: (viewport: Viewport | undefined) => void
  /** Reads the live viewport once per frame while a continuous reason is active. */
  getViewport: () => Viewport | null
  /** Frame scheduler override, e.g. a fake rAF in jsdom tests. */
  scheduleFrame?: FrameScheduler
  /** Frame canceller matching {@link RepaintSchedulerConfig.scheduleFrame}. */
  cancelFrame?: FrameCanceller
}

function defaultScheduleFrame(callback: () => void): FrameHandle {
  // jsdom without `pretendToBeVisual` (and the node environment) expose no rAF;
  // a zero-delay timeout keeps repaints ordered without inventing frames.
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame(callback)
  }

  return setTimeout(callback, 0) as unknown as FrameHandle
}

function defaultCancelFrame(handle: FrameHandle): void {
  if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(handle)
  } else {
    clearTimeout(handle)
  }
}

/**
 * Creates a repaint scheduler. Exactly one paint runs per animation frame no
 * matter how many requests or active reasons there are, and painting stops as
 * soon as the last request is served and the last continuous reason stops.
 */
export function createRepaintScheduler<Viewport>(
  config: RepaintSchedulerConfig<Viewport>,
): RepaintScheduler<Viewport> {
  const scheduleFrame = config.scheduleFrame ?? defaultScheduleFrame
  const cancelFrame = config.cancelFrame ?? defaultCancelFrame
  // Active continuous reasons; the loop keeps running while this is non-empty.
  const continuousReasons = new Set<string>()
  // Pending single paint; a plain `request()` queues one without a viewport.
  let paintQueued = false
  // Latest explicit viewport (last one wins); consumed by the next paint only.
  let explicitViewport: Viewport | undefined
  let hasExplicitViewport = false
  let frameHandle: FrameHandle | null = null
  let disposed = false

  const ensureFrame = (): void => {
    if (frameHandle === null) {
      frameHandle = scheduleFrame(tick)
    }
  }

  const tick = (): void => {
    frameHandle = null
    if (disposed) {
      return
    }

    const shouldPaint = paintQueued || hasExplicitViewport || continuousReasons.size > 0
    const useExplicit = hasExplicitViewport
    const explicit = explicitViewport
    paintQueued = false
    hasExplicitViewport = false
    explicitViewport = undefined
    if (shouldPaint) {
      config.paint(useExplicit ? explicit : (config.getViewport() ?? undefined))
    }

    if (continuousReasons.size > 0) {
      ensureFrame()
    }
  }

  return {
    request(viewport?: Viewport): void {
      if (disposed) {
        return
      }

      paintQueued = true
      if (viewport !== undefined) {
        explicitViewport = viewport
        hasExplicitViewport = true
      }
      ensureFrame()
    },
    startContinuous(reason: string): void {
      if (disposed) {
        return
      }

      continuousReasons.add(reason)
      ensureFrame()
    },
    stopContinuous(reason: string): void {
      continuousReasons.delete(reason)
      // A scheduled frame with nothing left to paint simply stops the loop.
    },
    isContinuous(reason: string): boolean {
      return continuousReasons.has(reason)
    },
    dispose(): void {
      disposed = true
      continuousReasons.clear()
      paintQueued = false
      hasExplicitViewport = false
      explicitViewport = undefined
      if (frameHandle !== null) {
        cancelFrame(frameHandle)
        frameHandle = null
      }
    },
  }
}
