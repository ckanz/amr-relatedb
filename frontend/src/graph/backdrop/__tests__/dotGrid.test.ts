import { describe, expect, it, vi } from 'vitest'
import { BACKDROP_DEFAULT_INK, type BackdropViewport } from '../../pathogenBackdrop'
import {
  BACKDROP_GRID_BASE_SPACING,
  BACKDROP_GRID_DOT_RADIUS_PX,
  BACKDROP_GRID_MIN_SCREEN_SPACING,
  BACKDROP_GRID_OPACITY,
  backdropGridDots,
  backdropGridSpacingWorld,
  dotGridLayer,
} from '../dotGrid'
import type { BackdropPaintContext } from '../pipeline'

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
    ink: BACKDROP_DEFAULT_INK,
    background: '#ffffff',
    landmarks: [],
    nodes: new Map(),
    ...overrides,
  }
}

describe('backdropGridSpacingWorld', () => {
  it('keeps the on-screen gap inside the adaptive window', () => {
    for (const zoom of [0.05, 0.1, 0.5, 1, 2, 8, 20]) {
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

  it('returns no dots for a degenerate viewport', () => {
    expect(backdropGridDots(60, viewport({ zoom: 0 }))).toEqual([])
    expect(backdropGridDots(0, viewport())).toEqual([])
  })
})

describe('dotGridLayer', () => {
  it('paints one batched dot path at the grid opacity', () => {
    const { context, alphas } = fakeContext()

    dotGridLayer.paint(paintContext(context))

    expect(context.beginPath).toHaveBeenCalledOnce()
    expect(context.fill).toHaveBeenCalledOnce()
    expect(context.arc).toHaveBeenCalled()
    expect(context.fillStyle).toBe(BACKDROP_DEFAULT_INK)
    expect(alphas[0]).toBe(BACKDROP_GRID_OPACITY)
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
})
