import { describe, expect, it, vi } from 'vitest'
import type { BackdropViewport } from '../../pathogenBackdrop'
import {
  BACKDROP_GRID_FADE_END_PX,
  BACKDROP_GRID_FADE_START_PX,
  BACKDROP_GRID_OPACITY,
  BACKDROP_GRID_SPACING,
  backdropGridAlpha,
  backdropGridLines,
  gridLayer,
} from '../grid'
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

describe('backdropGridLines', () => {
  it('places lines at fixed world multiples of the spacing', () => {
    const { xs, ys } = backdropGridLines(viewport())

    // World x = -400..400 is visible at zoom 1: lines at -400, -200, 0, 200, 400.
    expect(xs).toEqual([0, 200, 400, 600, 800])
    expect(ys).toEqual([100, 300, 500])
  })

  it('moves every line by exactly the pan, like the graph', () => {
    const before = backdropGridLines(viewport())
    const after = backdropGridLines(viewport({ panX: 30 }))

    // The line at world x = 0 sits at the centre, then 30 px to the left.
    expect(before.xs).toContain(400)
    expect(after.xs).toContain(370)
  })

  it('keeps the same world spacing at every zoom level (no density switch)', () => {
    for (const zoom of [0.15, 0.4, 1, 3, 8]) {
      const { xs } = backdropGridLines(viewport({ zoom, width: 4000 }))
      for (let index = 1; index < xs.length; index += 1) {
        expect(xs[index] - xs[index - 1]).toBeCloseTo(BACKDROP_GRID_SPACING * zoom)
      }
    }
  })

  it('accounts for the device pixel ratio in the NVL zoom', () => {
    const { xs } = backdropGridLines(viewport({ zoom: 2, devicePixelRatio: 2 }))

    expect(xs[1] - xs[0]).toBeCloseTo(BACKDROP_GRID_SPACING)
  })
})

describe('backdropGridAlpha', () => {
  it('is fully opaque at normal zooms and fades out zoomed far out', () => {
    const atStart = BACKDROP_GRID_FADE_START_PX / BACKDROP_GRID_SPACING
    const atEnd = BACKDROP_GRID_FADE_END_PX / BACKDROP_GRID_SPACING

    expect(backdropGridAlpha(1)).toBe(BACKDROP_GRID_OPACITY)
    expect(backdropGridAlpha(atStart)).toBeCloseTo(BACKDROP_GRID_OPACITY)
    expect(backdropGridAlpha((atStart + atEnd) / 2)).toBeCloseTo(BACKDROP_GRID_OPACITY / 2)
    expect(backdropGridAlpha(atEnd)).toBe(0)
    expect(backdropGridAlpha(0)).toBe(0)
  })
})

describe('gridLayer', () => {
  function fakeContext() {
    return {
      globalAlpha: 1,
      strokeStyle: '',
      lineWidth: 0,
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
    }
  }

  function paint(ctx: ReturnType<typeof fakeContext>, overrides: Partial<BackdropViewport> = {}) {
    gridLayer.paint({
      ctx: ctx as unknown as CanvasRenderingContext2D,
      viewport: viewport(overrides),
      ink: '#000',
      gridInk: '#abcdef',
      background: '#fff',
      names: [],
      namesOpacity: 1,
    } satisfies BackdropPaintContext)
  }

  it('strokes one crisp line per grid position in the theme ink', () => {
    const ctx = fakeContext()

    paint(ctx)

    expect(ctx.strokeStyle).toBe('#abcdef')
    expect(ctx.moveTo).toHaveBeenCalledTimes(5 + 3)
    expect(ctx.moveTo).toHaveBeenCalledWith(200.5, 0)
    expect(ctx.stroke).toHaveBeenCalledTimes(1)
    expect(ctx.globalAlpha).toBe(1)
  })

  it('paints nothing once zoomed out past the fade', () => {
    const ctx = fakeContext()

    paint(ctx, { zoom: 0.01 })

    expect(ctx.stroke).not.toHaveBeenCalled()
  })
})
