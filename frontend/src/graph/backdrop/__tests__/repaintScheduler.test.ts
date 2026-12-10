import { describe, expect, it, vi } from 'vitest'
import { createRepaintScheduler } from '../repaintScheduler'

/** Viewport snapshot shape used by the tests (the scheduler is generic over it). */
interface TestViewport {
  zoom: number
  panX: number
  panY: number
}

/**
 * A fake `requestAnimationFrame` whose frames only run when the test flushes them, so
 * "one paint per animation frame" can be asserted deterministically.
 */
function createFakeRaf() {
  const handles = new Map<number, () => void>()
  let nextHandle = 0
  let cancelled = 0

  return {
    scheduleFrame: (callback: () => void) => {
      nextHandle += 1
      handles.set(nextHandle, callback)
      return nextHandle
    },
    cancelFrame: (handle: number) => {
      if (handles.delete(handle)) {
        cancelled += 1
      }
    },
    /** Runs the currently queued frame callbacks (one animation frame). */
    flush: () => {
      const callbacks = [...handles.values()]
      handles.clear()
      for (const callback of callbacks) {
        callback()
      }
    },
    pending: () => handles.size,
    cancelledCount: () => cancelled,
  }
}

function createHarness(liveViewport: TestViewport | null = { zoom: 1, panX: 0, panY: 0 }) {
  const paint = vi.fn()
  const getViewport = vi.fn(() => liveViewport)
  const raf = createFakeRaf()
  const scheduler = createRepaintScheduler<TestViewport>({
    paint,
    getViewport,
    scheduleFrame: raf.scheduleFrame,
    cancelFrame: raf.cancelFrame,
  })

  return { scheduler, paint, getViewport, raf }
}

describe('createRepaintScheduler', () => {
  it('coalesces several requests within one frame into exactly one paint', () => {
    const { scheduler, paint, raf } = createHarness()

    scheduler.request({ zoom: 1, panX: 0, panY: 0 })
    scheduler.request({ zoom: 2, panX: 10, panY: 5 })
    scheduler.request({ zoom: 3, panX: 20, panY: 10 })
    expect(paint).not.toHaveBeenCalled()
    expect(raf.pending()).toBe(1)

    raf.flush()

    expect(paint).toHaveBeenCalledTimes(1)
    // The most recent explicit viewport wins.
    expect(paint).toHaveBeenCalledWith({ zoom: 3, panX: 20, panY: 10 })
    // The served frame is not rescheduled without a new request.
    expect(raf.pending()).toBe(0)
  })

  it('keeps an explicit viewport even when a viewport-less request follows it', () => {
    const { scheduler, paint, raf } = createHarness()

    // NVL mouse callbacks report the final viewport before committing it; a later
    // viewport-less trigger must not fall back to the stale live value.
    scheduler.request({ zoom: 2, panX: 100, panY: 50 })
    scheduler.request()
    raf.flush()

    expect(paint).toHaveBeenCalledTimes(1)
    expect(paint).toHaveBeenCalledWith({ zoom: 2, panX: 100, panY: 50 })
  })

  it('reads the live viewport when a request carries none', () => {
    const liveViewport: TestViewport = { zoom: 1, panX: 0, panY: 0 }
    const { scheduler, paint, raf } = createHarness(liveViewport)

    scheduler.request()
    liveViewport.zoom = 4
    raf.flush()

    // The viewport is read at paint time, so the latest committed state is used.
    expect(paint).toHaveBeenCalledWith({ zoom: 4, panX: 0, panY: 0 })
  })

  it('paints once per frame while a continuous reason is active and stops after', () => {
    const { scheduler, paint, raf, getViewport } = createHarness()

    scheduler.startContinuous('layout')
    for (let frame = 0; frame < 3; frame += 1) {
      raf.flush()
      expect(paint).toHaveBeenCalledTimes(frame + 1)
      expect(getViewport).toHaveBeenCalledTimes(frame + 1)
      // Exactly one frame is pending while the reason is active.
      expect(raf.pending()).toBe(1)
    }

    scheduler.stopContinuous('layout')
    raf.flush()
    const settledPaints = paint.mock.calls.length

    // With no reasons left, the loop stops: no further frames or paints.
    expect(raf.pending()).toBe(0)
    raf.flush()
    raf.flush()
    expect(paint).toHaveBeenCalledTimes(settledPaints)
    expect(scheduler.isContinuous('layout')).toBe(false)
  })

  it('keeps the loop alive while any one of several reasons is active', () => {
    const { scheduler, paint, raf } = createHarness()

    scheduler.startContinuous('layout')
    scheduler.startContinuous('zoom-transition')
    raf.flush()
    expect(paint).toHaveBeenCalledTimes(1)

    scheduler.stopContinuous('layout')
    raf.flush()
    expect(paint).toHaveBeenCalledTimes(2)
    expect(raf.pending()).toBe(1)

    scheduler.stopContinuous('zoom-transition')
    raf.flush()
    expect(paint).toHaveBeenCalledTimes(2)
    expect(raf.pending()).toBe(0)
  })

  it('uses the live viewport again after an explicit viewport was consumed', () => {
    const liveViewport: TestViewport = { zoom: 1, panX: 0, panY: 0 }
    const { scheduler, paint, raf } = createHarness(liveViewport)

    scheduler.startContinuous('zoom-transition')
    // A mouse event lands during the animation; its exact viewport wins this frame.
    scheduler.request({ zoom: 2, panX: 100, panY: 50 })
    raf.flush()
    expect(paint).toHaveBeenLastCalledWith({ zoom: 2, panX: 100, panY: 50 })

    // The next animation frame goes back to the live viewport.
    liveViewport.zoom = 3
    raf.flush()
    expect(paint).toHaveBeenLastCalledWith({ zoom: 3, panX: 0, panY: 0 })
  })

  it('cancels pending frames on dispose so nothing paints afterwards', () => {
    const { scheduler, paint, raf } = createHarness()

    scheduler.request({ zoom: 2, panX: 10, panY: 5 })
    scheduler.startContinuous('layout')
    expect(raf.pending()).toBe(1)

    scheduler.dispose()
    expect(raf.pending()).toBe(0)
    expect(raf.cancelledCount()).toBe(1)

    raf.flush()
    expect(paint).not.toHaveBeenCalled()

    // Requests after disposal are ignored.
    scheduler.request()
    scheduler.startContinuous('layout')
    expect(raf.pending()).toBe(0)
    raf.flush()
    expect(paint).not.toHaveBeenCalled()
  })

  it('paints with an undefined viewport when NVL exposes none yet', () => {
    const { scheduler, paint, raf } = createHarness(null)

    scheduler.request()
    raf.flush()

    expect(paint).toHaveBeenCalledTimes(1)
    expect(paint).toHaveBeenCalledWith(undefined)
  })
})
