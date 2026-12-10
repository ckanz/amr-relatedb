import { describe, expect, it } from 'vitest'
import type { BackdropViewport } from '../../pathogenBackdrop'
import { BACKDROP_LABEL_ALPHA_FLOOR } from '../labelLegibility'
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

describe('createLabelSmoother alpha easing', () => {
  it('snaps to the target alpha on a label’s first paint', () => {
    const smoother = createLabelSmoother()

    smoother.beginFrame(viewport, 0)

    expect(smoother.alpha('p1', 0.25)).toBe(0.25)
  })

  it('eases between alpha extremes instead of flickering on the next frame', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.alpha('p1', 1)

    // The node moves off the name between two frames: the alpha steps part of
    // the way, never jumping straight from the floor to full strength.
    smoother.beginFrame(viewport, 16)
    const eased = smoother.alpha('p1', BACKDROP_LABEL_ALPHA_FLOOR)

    expect(eased).toBeGreaterThan(BACKDROP_LABEL_ALPHA_FLOOR)
    expect(eased).toBeLessThan(1)
  })

  it('moves monotonically toward the target over consecutive frames', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.alpha('p1', 1)

    let previous = 1
    for (let frame = 1; frame <= 10; frame += 1) {
      smoother.beginFrame(viewport, frame * 16)
      const value = smoother.alpha('p1', BACKDROP_LABEL_ALPHA_FLOOR)
      expect(value).toBeLessThan(previous)
      previous = value
    }
    expect(previous).toBeGreaterThan(BACKDROP_LABEL_ALPHA_FLOOR)
  })

  it('converges on the target alpha after repeated frames', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.alpha('p1', 1)

    let value = 1
    for (let frame = 1; frame <= 60; frame += 1) {
      smoother.beginFrame(viewport, frame * 16)
      value = smoother.alpha('p1', BACKDROP_LABEL_ALPHA_FLOOR)
    }

    expect(value).toBeCloseTo(BACKDROP_LABEL_ALPHA_FLOOR, 2)
  })

  it('snaps the alpha after a long pause between paints instead of crawling', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.alpha('p1', 1)

    smoother.beginFrame(viewport, 1000 + 20 * BACKDROP_LABEL_EASE_MS)
    expect(smoother.alpha('p1', 0.25)).toBeCloseTo(0.25, 6)
  })

  it('snaps the alpha when the viewport moved, so the fade tracks pan and zoom', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.alpha('p1', 1)

    smoother.beginFrame({ ...viewport, zoom: 2 }, 16)
    expect(smoother.alpha('p1', 0.25)).toBe(0.25)
  })

  it('snaps the alpha after reset (first paint after a graph change)', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.alpha('p1', 1)

    smoother.reset()
    smoother.beginFrame(viewport, 16)
    expect(smoother.alpha('p1', 0.25)).toBe(0.25)
  })

  it('eases each label’s alpha independently', () => {
    const smoother = createLabelSmoother()
    smoother.beginFrame(viewport, 0)
    smoother.alpha('p1', 1)
    smoother.alpha('p2', BACKDROP_LABEL_ALPHA_FLOOR)

    smoother.beginFrame(viewport, 16)
    const p1 = smoother.alpha('p1', BACKDROP_LABEL_ALPHA_FLOOR)
    const p2 = smoother.alpha('p2', 1)

    expect(p1).toBeLessThan(1)
    expect(p2).toBeGreaterThan(BACKDROP_LABEL_ALPHA_FLOOR)
  })
})
