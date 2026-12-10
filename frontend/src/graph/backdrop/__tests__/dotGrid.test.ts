import { describe, expect, it, vi } from 'vitest'
import type { BackdropViewport } from '../../pathogenBackdrop'
import { createLabelSmoother } from '../labelSmoothing'
import { BACKDROP_DEFAULT_GRID_INK, type BackdropPaintContext } from '../pipeline'
import {
  BACKDROP_GRID_BASE_SPACING,
  BACKDROP_GRID_DOT_RADIUS_PX,
  BACKDROP_GRID_FADE_FRACTION,
  BACKDROP_GRID_MAX_DOTS,
  BACKDROP_GRID_MIN_SCREEN_SPACING,
  backdropGridDots,
  backdropGridLevels,
  backdropGridSpacingWorld,
  dotGridLayer,
} from '../dotGrid'

const viewport = (overrides: Partial<BackdropViewport> = {}): BackdropViewport => ({
  zoom: 1,
  panX: 0,
  panY: 0,
  width: 800,
  height: 600,
  devicePixelRatio: 1,
  ...overrides,
})

function fakeContext() {
  const alphas: number[] = []
  const context = {
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    fill: vi.fn(() => {
      alphas.push(context.globalAlpha)
    }),
    fillStyle: '',
    globalAlpha: 1,
  }

  return { context, alphas }
}

function paintContext(
  ctx: ReturnType<typeof fakeContext>['context'],
  overrides: Partial<BackdropPaintContext> = {},
): BackdropPaintContext {
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    viewport: viewport(),
    ink: '#78828c',
    gridInk: BACKDROP_DEFAULT_GRID_INK,
    background: '#ffffff',
    landmarks: [],
    nodes: new Map(),
    relationships: [],
    clusters: new Map(),
    smoother: createLabelSmoother(),
    obstacles: [],
    ...overrides,
  }
}

describe('backdropGridSpacingWorld', () => {
  it('keeps the on-screen gap inside the adaptive window across a wide zoom range', () => {
    const zooms = [0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8, 10]
    for (let zoom = 0.05; zoom < 10; zoom *= 1.37) {
      zooms.push(zoom)
    }
    for (const zoom of zooms) {
      const spacing = backdropGridSpacingWorld(zoom)
      const screenSpacing = spacing * zoom
      expect(screenSpacing).toBeGreaterThanOrEqual(BACKDROP_GRID_MIN_SCREEN_SPACING)
      expect(screenSpacing).toBeLessThan(BACKDROP_GRID_MIN_SCREEN_SPACING * 2)
    }
  })

  it('uses a power-of-two multiple of the base world spacing', () => {
    for (const zoom of [0.05, 0.2, 1, 3, 12]) {
      const doublings = Math.log2(backdropGridSpacingWorld(zoom) / BACKDROP_GRID_BASE_SPACING)
      expect(doublings).toBeCloseTo(Math.round(doublings), 6)
    }
  })

  it('falls back to the base spacing for a non-positive or non-finite zoom', () => {
    expect(backdropGridSpacingWorld(0)).toBe(BACKDROP_GRID_BASE_SPACING)
    expect(backdropGridSpacingWorld(-1)).toBe(BACKDROP_GRID_BASE_SPACING)
    expect(backdropGridSpacingWorld(Number.NaN)).toBe(BACKDROP_GRID_BASE_SPACING)
    expect(backdropGridSpacingWorld(Number.POSITIVE_INFINITY)).toBe(BACKDROP_GRID_BASE_SPACING)
  })
})

describe('backdropGridLevels', () => {
  it('returns a single full-strength level mid-band', () => {
    // 120 * 0.35 = 42 CSS px: comfortably inside [28, 56), outside both fade zones.
    const levels = backdropGridLevels(0.35)
    expect(levels).toHaveLength(1)
    expect(levels[0].spacingWorld).toBeCloseTo(120, 6)
    expect(levels[0].alpha).toBe(1)
  })

  it('cross-fades with complementary alphas near the zoom-out threshold', () => {
    // 120 * 0.24 = 28.8 CSS px: inside the bottom fade zone (u < 1.25).
    const levels = backdropGridLevels(0.24)
    const u = (28.8 / BACKDROP_GRID_MIN_SCREEN_SPACING)
    const expectedPrimary = 0.5 + 0.5 * ((u - 1) / BACKDROP_GRID_FADE_FRACTION)

    expect(levels).toHaveLength(2)
    expect(levels[0].spacingWorld).toBeCloseTo(120, 6)
    expect(levels[1].spacingWorld).toBeCloseTo(240, 6)
    expect(levels[0].alpha).toBeCloseTo(expectedPrimary)
    expect(levels[1].alpha).toBeCloseTo(1 - expectedPrimary)
    expect(levels[0].alpha + levels[1].alpha).toBeCloseTo(1)
  })

  it('cross-fades with complementary alphas near the zoom-in threshold', () => {
    // 120 * 0.45 = 54 CSS px: inside the top fade zone (u > 1.75).
    const levels = backdropGridLevels(0.45)
    const u = 54 / BACKDROP_GRID_MIN_SCREEN_SPACING
    const expectedPrimary = 0.5 + 0.5 * ((2 - u) / BACKDROP_GRID_FADE_FRACTION)

    expect(levels).toHaveLength(2)
    expect(levels[0].spacingWorld).toBeCloseTo(120, 6)
    expect(levels[1].spacingWorld).toBeCloseTo(60, 6)
    expect(levels[0].alpha).toBeCloseTo(expectedPrimary)
    expect(levels[1].alpha).toBeCloseTo(1 - expectedPrimary)
    expect(levels[0].alpha + levels[1].alpha).toBeCloseTo(1)
  })

  it('hands off continuously across a density threshold: no alpha pop', () => {
    // The threshold where the 120-unit lattice hits the 28px band floor (and the
    // 240-unit lattice hits the 56px band ceiling). Just below it the 240 lattice is
    // primary; just above it the 120 lattice is. Both sides must paint the same two
    // spacings with nearly equal alphas.
    const threshold = BACKDROP_GRID_MIN_SCREEN_SPACING / BACKDROP_GRID_BASE_SPACING
    const below = backdropGridLevels(threshold * 0.999)
    const above = backdropGridLevels(threshold * 1.001)

    const alphaOf = (levels: ReturnType<typeof backdropGridLevels>, spacing: number) =>
      levels.find((level) => Math.abs(level.spacingWorld - spacing) < 1e-6)?.alpha ?? 0
    expect(Math.abs(alphaOf(below, 120) - alphaOf(above, 120))).toBeLessThan(0.02)
    expect(Math.abs(alphaOf(below, 240) - alphaOf(above, 240))).toBeLessThan(0.02)
    expect(alphaOf(above, 120)).toBeGreaterThan(0.4)
    expect(alphaOf(above, 120)).toBeLessThan(0.6)
  })

  it('falls back to a single base level for a non-positive or non-finite zoom', () => {
    expect(backdropGridLevels(0)).toEqual([{ spacingWorld: BACKDROP_GRID_BASE_SPACING, alpha: 1 }])
    expect(backdropGridLevels(Number.NaN)).toEqual([
      { spacingWorld: BACKDROP_GRID_BASE_SPACING, alpha: 1 },
    ])
  })
})

describe('backdropGridDots', () => {
  it('anchors the grid to world coordinates: panning moves every dot', () => {
    const spacing = backdropGridSpacingWorld(1)
    const centered = backdropGridDots(spacing, viewport())
    const panned = backdropGridDots(spacing, viewport({ panX: 10, panY: 20 }))

    expect(centered.length).toBeGreaterThan(0)
    expect(panned).not.toEqual(centered)
    // A one-grid pan shows the same world dots again (the grid is world-locked).
    expect(backdropGridDots(spacing, viewport({ panX: spacing, panY: spacing }))).toEqual(
      centered,
    )
  })

  it('moves every dot by exactly delta * zoom / devicePixelRatio when panning', () => {
    const zoom = 3
    const devicePixelRatio = 2
    const cssZoom = zoom / devicePixelRatio
    const delta = 9
    const spacing = backdropGridSpacingWorld(cssZoom)
    const base = viewport({ zoom, devicePixelRatio })
    const centered = backdropGridDots(spacing, base)
    const panned = backdropGridDots(spacing, viewport({ ...base, panX: delta }))

    // Every centered dot that stays on screen after the pan appears in the panned
    // paint at exactly its old position shifted by -delta * zoom / devicePixelRatio.
    let matched = 0
    for (const dot of centered) {
      const shiftedX = dot.x - delta * cssZoom
      if (shiftedX < -BACKDROP_GRID_DOT_RADIUS_PX || shiftedX > base.width + BACKDROP_GRID_DOT_RADIUS_PX) {
        continue
      }

      expect(
        panned.some(
          (candidate) =>
            Math.abs(candidate.x - shiftedX) < 1e-6 && Math.abs(candidate.y - dot.y) < 1e-6,
        ),
      ).toBe(true)
      matched += 1
    }
    expect(matched).toBeGreaterThan(0)
  })

  it('keeps every dot inside the viewport bounds', () => {
    const dots = backdropGridDots(60, viewport({ zoom: 2, panX: 37, panY: -13 }))

    expect(dots.length).toBeGreaterThan(0)
    for (const dot of dots) {
      expect(dot.x).toBeGreaterThanOrEqual(-BACKDROP_GRID_DOT_RADIUS_PX)
      expect(dot.x).toBeLessThanOrEqual(800 + BACKDROP_GRID_DOT_RADIUS_PX)
      expect(dot.y).toBeGreaterThanOrEqual(-BACKDROP_GRID_DOT_RADIUS_PX)
      expect(dot.y).toBeLessThanOrEqual(600 + BACKDROP_GRID_DOT_RADIUS_PX)
    }
  })

  it('honours the device pixel ratio when projecting world points', () => {
    const dots = backdropGridDots(240, viewport({ zoom: 2, devicePixelRatio: 2 }))

    // 240 world units at 1x CSS zoom project 240px apart; the first visible column
    // starts 160px from the left edge.
    const xs = [...new Set(dots.map((dot) => dot.x))].sort((a, b) => a - b)
    expect(xs[0]).toBeCloseTo(160)
    expect(xs[1] - xs[0]).toBeCloseTo(240)
  })

  it('never returns more dots than the requested cap', () => {
    // A 1-unit lattice on an 800x600 viewport would be ~480k dots; the cap bites.
    expect(backdropGridDots(1, viewport())).toHaveLength(BACKDROP_GRID_MAX_DOTS)
    expect(backdropGridDots(1, viewport(), 17)).toHaveLength(17)
    expect(backdropGridDots(1, viewport(), 0)).toEqual([])
  })

  it('returns no dots for a degenerate viewport', () => {
    expect(backdropGridDots(60, viewport({ zoom: 0 }))).toEqual([])
    expect(backdropGridDots(0, viewport())).toEqual([])
  })
})

describe('dotGridLayer', () => {
  it('paints one batched dot path per level in the grid ink at full strength', () => {
    const { context, alphas } = fakeContext()

    dotGridLayer.paint(paintContext(context, { viewport: viewport({ zoom: 0.35 }) }))

    expect(context.beginPath).toHaveBeenCalledOnce()
    expect(context.fill).toHaveBeenCalledOnce()
    expect(context.arc).toHaveBeenCalled()
    expect(context.fillStyle).toBe(BACKDROP_DEFAULT_GRID_INK)
    expect(alphas[0]).toBe(1)
  })

  it('paints both cross-fade levels with complementary alphas near a threshold', () => {
    const { context, alphas } = fakeContext()

    // Zoom 1 puts the 120-unit lattice at 30 CSS px, inside the bottom fade zone.
    dotGridLayer.paint(paintContext(context))

    expect(context.fill).toHaveBeenCalledTimes(2)
    expect(alphas).toHaveLength(2)
    expect(alphas[0] + alphas[1]).toBeCloseTo(1)
    expect(alphas[0]).toBeGreaterThan(0)
    expect(alphas[1]).toBeGreaterThan(0)
  })

  it('restores the context alpha after painting', () => {
    const { context } = fakeContext()

    dotGridLayer.paint(paintContext(context))

    expect(context.globalAlpha).toBe(1)
  })

  it('moves with the viewport: panning shifts the painted dot positions', () => {
    const { context: centered } = fakeContext()
    dotGridLayer.paint(paintContext(centered))
    const { context: panned } = fakeContext()
    dotGridLayer.paint(paintContext(panned, { viewport: viewport({ panX: 10, panY: 0 }) }))

    const firstCentered = centered.arc.mock.calls[0] as [number, number, number, number, number]
    const firstPanned = panned.arc.mock.calls[0] as [number, number, number, number, number]
    expect(firstPanned[0] - firstCentered[0]).toBeCloseTo(-10)
  })

  it('moves every painted dot by exactly delta * zoom / devicePixelRatio', () => {
    // Mid-band (single level, u ~ 1.6) and a device pixel ratio of 2, so the CSS zoom
    // conversion is exercised rather than the identity.
    const zoom = 3
    const devicePixelRatio = 2
    const cssZoom = zoom / devicePixelRatio
    const spacingWorld = backdropGridSpacingWorld(cssZoom)
    const deltaWorld = spacingWorld * 0.4
    const centered = fakeContext()
    dotGridLayer.paint(
      paintContext(centered.context, { viewport: viewport({ zoom, devicePixelRatio }) }),
    )
    const panned = fakeContext()
    dotGridLayer.paint(
      paintContext(panned.context, {
        viewport: viewport({ zoom, devicePixelRatio, panX: deltaWorld }),
      }),
    )

    const centeredDots = centered.context.arc.mock.calls as Array<
      [number, number, number, number, number]
    >
    const pannedDots = panned.context.arc.mock.calls as Array<
      [number, number, number, number, number]
    >
    expect(centeredDots.length).toBeGreaterThan(0)
    const expectedShift = -deltaWorld * cssZoom
    let matched = 0
    for (const [x, y] of centeredDots) {
      const shiftedX = x + expectedShift
      if (shiftedX < -BACKDROP_GRID_DOT_RADIUS_PX || shiftedX > 800 + BACKDROP_GRID_DOT_RADIUS_PX) {
        continue
      }
      expect(
        pannedDots.some(
          ([px, py]) => Math.abs(px - shiftedX) < 1e-6 && Math.abs(py - y) < 1e-6,
        ),
      ).toBe(true)
      matched += 1
    }
    expect(matched).toBeGreaterThan(0)
  })

  it('never paints more dots than the shared cap, even while cross-fading', () => {
    const { context } = fakeContext()

    // A huge viewport at a fade-zone zoom (120 * 0.25 = 30 CSS px, u ~ 1.07) makes
    // both levels dense; the shared budget still caps the total dot count.
    dotGridLayer.paint(
      paintContext(context, {
        viewport: viewport({ zoom: 0.25, width: 4000, height: 4000 }),
      }),
    )

    expect(context.arc.mock.calls.length).toBeLessThanOrEqual(BACKDROP_GRID_MAX_DOTS)
    expect(context.arc.mock.calls.length).toBeGreaterThan(0)
  })
})
