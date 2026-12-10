import { describe, expect, it, vi } from 'vitest'
import {
  BACKDROP_INK_OPACITY,
  BACKDROP_MIN_FONT_PX,
  BACKDROP_WORLD_FONT_SIZE,
  type BackdropLandmark,
} from '../../pathogenBackdrop'
import { BACKDROP_FADED_LABEL_ALPHA } from '../namePlacement'
import { BACKDROP_DEFAULT_NODE_WORLD_RADIUS, type BackdropNodeSnapshot } from '../pipeline'
import { BACKDROP_HALO_WIDTH_RATIO, pathogenNamesLayer } from '../pathogenNames'
import type { BackdropPaintContext } from '../pipeline'

const landmark: BackdropLandmark = {
  id: 'p1',
  name: 'Klebsiella pneumoniae',
  x: 0,
  y: 0,
}

function fakeContext() {
  const alphas: number[] = []
  const context = {
    font: '',
    textAlign: '',
    textBaseline: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    lineJoin: '',
    globalAlpha: 1,
    strokeText: vi.fn(),
    fillText: vi.fn(() => {
      alphas.push(context.globalAlpha)
    }),
  }

  return { context, alphas }
}

function paintContext(
  ctx: ReturnType<typeof fakeContext>['context'],
  overrides: Partial<BackdropPaintContext> = {},
): BackdropPaintContext {
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    viewport: { zoom: 1, panX: 0, panY: 0, width: 800, height: 600, devicePixelRatio: 1 },
    ink: '#123456',
    gridInk: '#e2e3e5',
    background: '#ffffff',
    landmarks: [landmark],
    nodes: new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
    ]),
    ...overrides,
  }
}

describe('pathogenNamesLayer', () => {
  it('strokes a background halo and fills the ink for every name', () => {
    const { context } = fakeContext()

    pathogenNamesLayer.paint(paintContext(context))

    expect(context.strokeText).toHaveBeenCalledWith(
      'Klebsiella pneumoniae',
      expect.any(Number),
      expect.any(Number),
    )
    expect(context.fillText).toHaveBeenCalledWith(
      'Klebsiella pneumoniae',
      expect.any(Number),
      expect.any(Number),
    )
    expect(context.strokeStyle).toBe('#ffffff')
    expect(context.fillStyle).toBe('#123456')
    expect(context.lineJoin).toBe('round')
    expect(context.lineWidth).toBeGreaterThanOrEqual(2)
    expect(context.font).toContain(`${BACKDROP_WORLD_FONT_SIZE}px`)
  })

  it('applies the theme ink opacity and restores the context alpha', () => {
    const { context, alphas } = fakeContext()

    pathogenNamesLayer.paint(paintContext(context))

    expect(alphas[0]).toBeCloseTo(BACKDROP_INK_OPACITY)
    expect(context.globalAlpha).toBe(1)
  })

  it('fades a label that is still covered by a node', () => {
    const { context, alphas } = fakeContext()
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
      ['blocker', { x: 0, y: 0, radius: 600 }],
    ])

    pathogenNamesLayer.paint(paintContext(context, { nodes }))

    expect(alphas[0]).toBeCloseTo(BACKDROP_INK_OPACITY * BACKDROP_FADED_LABEL_ALPHA)
  })

  it('scales the halo width with the font size', () => {
    const { context } = fakeContext()

    pathogenNamesLayer.paint(
      paintContext(context, {
        viewport: { zoom: 2, panX: 0, panY: 0, width: 800, height: 600, devicePixelRatio: 1 },
      }),
    )

    expect(context.lineWidth).toBeCloseTo(
      BACKDROP_WORLD_FONT_SIZE * 2 * BACKDROP_HALO_WIDTH_RATIO,
    )
  })

  it('paints nothing when no pathogen is pinned', () => {
    const { context } = fakeContext()

    pathogenNamesLayer.paint(paintContext(context, { landmarks: [] }))

    expect(context.strokeText).not.toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('paints nothing at very low zoom, where names fade out completely', () => {
    const { context } = fakeContext()

    pathogenNamesLayer.paint(
      paintContext(context, {
        viewport: { zoom: 0.01, panX: 0, panY: 0, width: 800, height: 600, devicePixelRatio: 1 },
      }),
    )

    expect(context.strokeText).not.toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('never shrinks the fitted font below the readable minimum', () => {
    const { context } = fakeContext()
    const names = [
      'Citrobacter freundii',
      'Enterococcus faecium',
      'Escherichia coli',
      'Klebsiella pneumoniae',
      'Pseudomonas aeruginosa',
      'Salmonella enterica',
      'Staphylococcus aureus',
      'Streptococcus pneumoniae',
    ]
    const landmarks = names.map((name, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / names.length
      return { id: `p${index}`, name, x: 380 * Math.cos(angle), y: 380 * Math.sin(angle) }
    })
    const nodes = new Map<string, BackdropNodeSnapshot>(
      landmarks.map((entry) => [
        entry.id,
        { x: entry.x, y: entry.y, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS },
      ]),
    )

    pathogenNamesLayer.paint(paintContext(context, { landmarks, nodes }))

    const size = Number(/ (\d+(?:\.\d+)?)px/.exec(context.font)?.[1])
    expect(size).toBeGreaterThanOrEqual(BACKDROP_MIN_FONT_PX)
    expect(context.fillText).toHaveBeenCalledTimes(names.length)
  })
})
