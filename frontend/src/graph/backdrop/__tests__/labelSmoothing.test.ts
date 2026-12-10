import { describe, expect, it } from 'vitest'
import type { BackdropViewport } from '../../pathogenBackdrop'
import {
  BACKDROP_LABEL_EASE_MS,
  BACKDROP_LABEL_JITTER_PX,
  createLabelSmoother,
} from '../labelSmoothing'

const viewport: BackdropViewport = {
  zoom: 1,
  panX: 0,
  panY: 0,
  width: 800,
  height: 600,
  devicePixelRatio: 1,
}

describe('createLabelSmoother', () => {
  it('snaps to the target on a label’s first paint', () => {
    const smoother = createLabelSmoother()

    smoother.beginFrame(viewport, 0)

    expect(smoother.place('p1', 120, 80)).toEqual({ x: 120, y: 80 })
  })

  it('holds the painted position while the target moves inside the dead zone', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.place('p1', 120, 80)

    smoother.beginFrame(viewport, 16)
    const held = smoother.place('p1', 120 + BACKDROP_LABEL_JITTER_PX - 0.5, 80)

    expect(held).toEqual({ x: 120, y: 80 })
  })

  it('eases toward a target beyond the dead zone without overshooting', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.place('p1', 120, 80)

    // One nominal frame (~16 ms) of easing closes about 10% of the gap.
    smoother.beginFrame(viewport, 16)
    const moved = smoother.place('p1', 120 + 100, 80)

    expect(moved.x).toBeGreaterThan(120 + BACKDROP_LABEL_JITTER_PX)
    expect(moved.x).toBeLessThan(220)
    expect(moved.y).toBe(80)
  })

  it('converges on the target after repeated frames', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.place('p1', 120, 80)

    let position = { x: 120, y: 80 }
    for (let frame = 1; frame <= 40; frame += 1) {
      smoother.beginFrame(viewport, frame * 16)
      position = smoother.place('p1', 220, 80)
    }

    // Easing converges until the remaining gap enters the dead zone.
    expect(220 - position.x).toBeLessThanOrEqual(BACKDROP_LABEL_JITTER_PX)
  })

  it('snaps after a long pause between paints instead of crawling', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.place('p1', 120, 80)

    // A pause far longer than the easing time constant must not replay the glide.
    smoother.beginFrame(viewport, 1000 + 20 * BACKDROP_LABEL_EASE_MS)
    const snapped = smoother.place('p1', 220, 80)

    expect(snapped.x).toBeCloseTo(220, 6)
    expect(snapped.y).toBe(80)
  })

  it('snaps every label when the viewport moved, so labels track pan and zoom', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.place('p1', 120, 80)

    const panned = { ...viewport, panX: 50 }
    smoother.beginFrame(panned, 16)
    expect(smoother.place('p1', 170, 80)).toEqual({ x: 170, y: 80 })
  })

  it('snaps every label after reset (first paint after a graph change)', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.place('p1', 120, 80)

    smoother.reset()
    smoother.beginFrame(viewport, 16)
    expect(smoother.place('p1', 300, 400)).toEqual({ x: 300, y: 400 })
  })
})
