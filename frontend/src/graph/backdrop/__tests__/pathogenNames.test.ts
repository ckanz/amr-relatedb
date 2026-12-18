import { describe, expect, it, vi } from 'vitest'
import {
  BACKDROP_INK_OPACITY,
  BACKDROP_MAX_FONT_SCALE,
  BACKDROP_WORLD_FONT_SIZE,
  backdropFontSizeForPathogenCount,
  estimateLabelWidth,
  formatResistomeSubtitle,
  type BackdropLandmark,
  type BackdropResistome,
  type BackdropViewport,
} from '../../pathogenBackdrop'
import { BACKDROP_LABEL_ALPHA_FLOOR } from '../labelLegibility'
import {
  BACKDROP_DEFAULT_NODE_WORLD_RADIUS,
  type BackdropName,
  type BackdropNodeSnapshot,
  type BackdropPaintContext,
} from '../pipeline'
import {
  BACKDROP_HALO_WIDTH_RATIO,
  BACKDROP_MIN_HALO_WIDTH_PX,
  computeBackdropNames,
  pathogenNamesLayer,
  refreshBackdropNameDecoration,
} from '../pathogenNames'

const landmark: BackdropLandmark = { id: 'p1', name: 'Klebsiella pneumoniae', x: 0, y: 0 }

const richResistome = (overrides: Partial<BackdropResistome> = {}): BackdropResistome => ({
  hasResistomeData: true,
  isPriority: true,
  priorityLabel: 'Priority',
  visibleGeneCount: 1,
  totalGeneCount: 2,
  visibleDrugClassCount: 1,
  totalDrugClassCount: 1,
  visibleHarborsCount: 1,
  visiblePlasmidCount: 1,
  totalPlasmidGeneCount: 1,
  plasmidPercentage: 100,
  signatureGenes: [{ id: 'g1', name: 'KPC-2', prevalence: 11.5 }],
  ...overrides,
})

const viewport: BackdropViewport = {
  zoom: 1,
  panX: 0,
  panY: 0,
  width: 800,
  height: 600,
  devicePixelRatio: 1,
}

const placed: BackdropName = {
  id: 'p1',
  text: 'Klebsiella pneumoniae',
  x: 0,
  y: 120,
  fontSize: BACKDROP_WORLD_FONT_SIZE,
  alpha: 1,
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
    viewport,
    ink: '#123456',
    gridInk: '#e2e3e5',
    background: '#ffffff',
    names: [placed],
    namesOpacity: 1,
    ...overrides,
  }
}

function paintedAt(context: ReturnType<typeof fakeContext>['context']): { x: number; y: number } {
  const [call] = context.fillText.mock.calls as unknown as Array<[string, number, number]>
  if (call === undefined) {
    throw new Error('No name was painted')
  }
  return { x: call[1], y: call[2] }
}

describe('pathogenNamesLayer', () => {
  it('strokes a background halo and fills the ink for every name', () => {
    const { context } = fakeContext()

    pathogenNamesLayer.paint(paintContext(context))

    expect(context.strokeText).toHaveBeenCalledWith(placed.text, expect.any(Number), expect.any(Number))
    expect(context.fillText).toHaveBeenCalledWith(placed.text, expect.any(Number), expect.any(Number))
    // The halo is painted first, so the fill sits on top of it.
    expect(context.strokeText.mock.invocationCallOrder[0]).toBeLessThan(
      context.fillText.mock.invocationCallOrder[0],
    )
    expect(context.strokeStyle).toBe('#ffffff')
    expect(context.fillStyle).toBe('#123456')
    expect(context.lineJoin).toBe('round')
    expect(context.font).toContain(`${BACKDROP_WORLD_FONT_SIZE}px`)
  })

  it('paints coloured subtitle segments at full graph brightness', () => {
    const rich = { ...landmark, resistome: richResistome() }
    const [name] = computeBackdropNames(
      [rich],
      new Map([['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }]]),
      [],
      estimateLabelWidth,
    )
    const { context, alphas } = fakeContext()

    pathogenNamesLayer.paint(paintContext(context, { names: [name] }))

    // The title keeps the mural's ink opacity; subtitle pieces are fully opaque.
    expect(alphas[0]).toBeCloseTo(BACKDROP_INK_OPACITY)
    expect(alphas.length).toBeGreaterThan(2)
    for (const alpha of alphas.slice(1)) {
      expect(alpha).toBeCloseTo(1)
    }
    // Segments are painted left-aligned, then the caller's alignment is restored.
    expect(context.textAlign).toBe('center')
  })

  it('paints an ellipsized subtitle in plain ink at the title opacity', () => {
    const long = {
      ...landmark,
      resistome: richResistome({ totalGeneCount: 10 ** 20, totalDrugClassCount: 10 ** 20 }),
    }
    const [name] = computeBackdropNames(
      [long],
      new Map([['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }]]),
      [],
      estimateLabelWidth,
    )
    const { context, alphas } = fakeContext()

    pathogenNamesLayer.paint(paintContext(context, { names: [name] }))

    const texts = (context.fillText.mock.calls as unknown as Array<[string]>).map(([text]) => text)
    expect(texts).toHaveLength(2)
    expect(texts[1].endsWith('…')).toBe(true)
    expect(alphas).toEqual([BACKDROP_INK_OPACITY, BACKDROP_INK_OPACITY].map((a) => expect.closeTo(a)))
  })

  it('measures on the paint context when a name has no placement decoration', () => {
    const { context } = fakeContext()
    const measureText = vi.fn((text: string) => ({ width: text.length * 10 }))
    const rich = { ...landmark, resistome: richResistome() }

    pathogenNamesLayer.paint(
      paintContext(Object.assign(context, { measureText }), {
        names: [{ ...placed, landmark: rich }],
      }),
    )

    expect(measureText).toHaveBeenCalled()
    // Segments are laid out with the measured widths: each starts where the last ended.
    const segments = (context.fillText.mock.calls as unknown as Array<[string, number]>).slice(1)
    for (let index = 1; index < segments.length; index += 1) {
      const [previousText, previousX] = segments[index - 1]
      expect(segments[index][1]).toBeCloseTo(previousX + previousText.length * 10)
    }
  })

  it('takes the halo colour from the theme background, light or dark', () => {
    const dark = fakeContext()

    pathogenNamesLayer.paint(paintContext(dark.context, { background: '#141a21' }))

    expect(dark.context.strokeStyle).toBe('#141a21')
  })

  it('applies the ink opacity, legibility alpha, and fade-in, then restores the alpha', () => {
    const { context, alphas } = fakeContext()

    pathogenNamesLayer.paint(
      paintContext(context, { names: [{ ...placed, alpha: 0.5 }], namesOpacity: 0.5 }),
    )

    expect(alphas[0]).toBeCloseTo(BACKDROP_INK_OPACITY * 0.5 * 0.5)
    expect(context.globalAlpha).toBe(1)
  })

  it('projects names like map text: panning moves them by exactly the pan', () => {
    const before = fakeContext()
    const after = fakeContext()

    pathogenNamesLayer.paint(paintContext(before.context))
    pathogenNamesLayer.paint(paintContext(after.context, { viewport: { ...viewport, panX: 50, panY: -30 } }))

    const a = paintedAt(before.context)
    const b = paintedAt(after.context)
    expect(b.x - a.x).toBeCloseTo(-50)
    expect(b.y - a.y).toBeCloseTo(30)
  })

  it('scales the font and halo exactly with zoom, without clamping', () => {
    const zoomedIn = fakeContext()
    const zoomedOut = fakeContext()

    pathogenNamesLayer.paint(paintContext(zoomedIn.context, { viewport: { ...viewport, zoom: 4 } }))
    pathogenNamesLayer.paint(paintContext(zoomedOut.context, { viewport: { ...viewport, zoom: 0.2 } }))

    expect(zoomedIn.context.font).toContain(`${BACKDROP_WORLD_FONT_SIZE * 4}px`)
    expect(zoomedIn.context.lineWidth).toBeCloseTo(BACKDROP_WORLD_FONT_SIZE * 4 * BACKDROP_HALO_WIDTH_RATIO)
    expect(zoomedOut.context.font).toContain(`${BACKDROP_WORLD_FONT_SIZE * 0.2}px`)
    expect(zoomedOut.context.lineWidth).toBe(BACKDROP_MIN_HALO_WIDTH_PX)
  })

  it('paints nothing without names or at very low zoom', () => {
    const empty = fakeContext()
    const far = fakeContext()

    pathogenNamesLayer.paint(paintContext(empty.context, { names: [] }))
    pathogenNamesLayer.paint(paintContext(far.context, { viewport: { ...viewport, zoom: 0.01 } }))

    expect(empty.context.fillText).not.toHaveBeenCalled()
    expect(far.context.fillText).not.toHaveBeenCalled()
  })
})

describe('computeBackdropNames', () => {
  const nodes = (entries: Array<[string, number, number, number]>) =>
    new Map<string, BackdropNodeSnapshot>(entries.map(([id, x, y, radius]) => [id, { x, y, radius }]))

  it('places names in world space, independent of any viewport', () => {
    const [name] = computeBackdropNames(
      [landmark],
      nodes([['p1', 0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS]]),
      [],
      estimateLabelWidth,
    )

    // A lone pathogen gets its name centred below it, clear of its own node.
    expect(name.x).toBeCloseTo(0)
    expect(name.y).toBeGreaterThan(BACKDROP_DEFAULT_NODE_WORLD_RADIUS)
    // A lone pathogen has the whole map to itself, so its name uses the largest scale.
    expect(name.fontSize).toBe(BACKDROP_WORLD_FONT_SIZE * BACKDROP_MAX_FONT_SCALE)
    expect(name.text).toBe(landmark.name)
    expect(name.alpha).toBe(1)
  })

  it('enlarges names on sparse maps and returns to the base size on crowded ones', () => {
    expect(backdropFontSizeForPathogenCount(1)).toBe(BACKDROP_WORLD_FONT_SIZE * BACKDROP_MAX_FONT_SCALE)
    expect(backdropFontSizeForPathogenCount(3)).toBeCloseTo(BACKDROP_WORLD_FONT_SIZE * 2)
    expect(backdropFontSizeForPathogenCount(12)).toBe(BACKDROP_WORLD_FONT_SIZE)
    expect(backdropFontSizeForPathogenCount(40)).toBe(BACKDROP_WORLD_FONT_SIZE)
    for (let count = 1; count < 20; count += 1) {
      expect(backdropFontSizeForPathogenCount(count + 1)).toBeLessThanOrEqual(
        backdropFontSizeForPathogenCount(count),
      )
    }
  })

  it('moves the name clear of a cluster member sitting where it would go', () => {
    const [name] = computeBackdropNames(
      [landmark],
      nodes([
        ['p1', 0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS],
        ['gene', 0, 89, 16],
      ]),
      [{ source: 'p1', target: 'gene' }],
      estimateLabelWidth,
    )

    const halfWidth = estimateLabelWidth(landmark.name, name.fontSize) / 2
    const halfHeight = (name.fontSize * 1.15) / 2
    const coversGene =
      Math.abs(name.x) < halfWidth + 16 && Math.abs(name.y - 89) < halfHeight + 16
    expect(coversGene).toBe(false)
  })

  it('moves the name clear of a disconnected visible node sitting where it would go', () => {
    const [name] = computeBackdropNames(
      [landmark],
      nodes([
        ['p1', 0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS],
        ['stray', 0, 89, 16],
      ]),
      [],
      estimateLabelWidth,
    )

    const halfWidth = estimateLabelWidth(landmark.name, name.fontSize) / 2
    const halfHeight = (name.fontSize * 1.15) / 2
    const coversGene =
      Math.abs(name.x) < halfWidth + 16 && Math.abs(name.y - 89) < halfHeight + 16
    expect(coversGene).toBe(false)
  })

  it('fixes a lower legibility alpha for a name a node still covers', () => {
    // A huge unrelated node covers the whole area, so no placement can avoid it.
    const [name] = computeBackdropNames(
      [landmark],
      nodes([
        ['p1', 0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS],
        ['stray', 0, 0, 5000],
      ]),
      [],
      estimateLabelWidth,
    )

    expect(name.alpha).toBeCloseTo(BACKDROP_LABEL_ALPHA_FLOOR)
  })

  it('carries the measured title/subtitle bounds and ample angular space into painting', () => {
    const rich = { ...landmark, resistome: richResistome() }
    const [name] = computeBackdropNames(
      [rich],
      nodes([['p1', 0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS]]),
      [],
      estimateLabelWidth,
    )

    expect(name.landmark).toBe(rich)
    expect(name.ampleAngularSpace).toBe(true)
    expect(name.decoration).toBeDefined()
    expect(name.decoration?.width).toBeGreaterThanOrEqual(
      estimateLabelWidth(rich.name, name.fontSize),
    )
    expect(name.decoration?.subtitle).toBe(formatResistomeSubtitle(rich.resistome))
  })

  it('refreshes only decoration while preserving the settled placement and angular metadata', () => {
    const rich = { ...landmark, resistome: richResistome() }
    const [settled] = computeBackdropNames(
      [rich],
      nodes([['p1', 0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS]]),
      [],
      estimateLabelWidth,
    )
    const updated = {
      ...rich,
      resistome: richResistome({ visibleGeneCount: 2, totalGeneCount: 2 }),
    }

    const refreshed = refreshBackdropNameDecoration(settled, updated, estimateLabelWidth)

    expect(refreshed).not.toBe(settled)
    expect(refreshed.x).toBe(settled.x)
    expect(refreshed.y).toBe(settled.y)
    expect(refreshed.fontSize).toBe(settled.fontSize)
    expect(refreshed.ampleAngularSpace).toBe(settled.ampleAngularSpace)
    expect(refreshed.landmark).toBe(updated)
    expect(refreshed.decoration?.subtitle).toContain('2 genes')
    expect(refreshed.decoration).not.toBe(settled.decoration)

    const legacy = refreshBackdropNameDecoration(
      refreshed,
      { ...updated, resistome: undefined },
      estimateLabelWidth,
    )
    expect(legacy.decoration).toBeUndefined()
  })
})
