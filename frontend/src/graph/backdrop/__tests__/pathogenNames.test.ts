import { describe, expect, it, vi } from 'vitest'
import {
  BACKDROP_INK_OPACITY,
  BACKDROP_MIN_FONT_PX,
  BACKDROP_WORLD_FONT_SIZE,
  type BackdropLandmark,
  type BackdropViewport,
} from '../../pathogenBackdrop'
import { BACKDROP_LABEL_ALPHA_FLOOR, fadedAlpha } from '../labelLegibility'
import { createLabelSmoother } from '../labelSmoothing'
import { BACKDROP_DEFAULT_NODE_WORLD_RADIUS, type BackdropNodeSnapshot } from '../pipeline'
import {
  BACKDROP_HALO_WIDTH_RATIO,
  BACKDROP_MIN_HALO_WIDTH_PX,
  pathogenNamesLayer,
} from '../pathogenNames'
import type { BackdropPaintContext } from '../pipeline'

const landmark: BackdropLandmark = {
  id: 'p1',
  name: 'Klebsiella pneumoniae',
  x: 0,
  y: 0,
}

const viewport: BackdropViewport = {
  zoom: 1,
  panX: 0,
  panY: 0,
  width: 800,
  height: 600,
  devicePixelRatio: 1,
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
    landmarks: [landmark],
    nodes: new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
    ]),
    relationships: [],
    clusters: new Map<string, string>(),
    smoother: createLabelSmoother(),
    obstacles: [],
    ...overrides,
  }
}

/** Painted label centre for one name, parsed from the fill calls. */
function paintedAt(
  context: ReturnType<typeof fakeContext>['context'],
  name: string,
): { x: number; y: number } {
  const calls = context.fillText.mock.calls as unknown as Array<[string, number, number]>
  const call = calls.find(([text]) => text === name)
  if (call === undefined) {
    throw new Error(`The name "${name}" was not painted`)
  }

  return { x: call[1], y: call[2] }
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
    // The halo is painted first, so the fill sits on top of it.
    expect(context.strokeText.mock.invocationCallOrder[0]).toBeLessThan(
      context.fillText.mock.invocationCallOrder[0],
    )
    expect(context.strokeStyle).toBe('#ffffff')
    expect(context.fillStyle).toBe('#123456')
    expect(context.lineJoin).toBe('round')
    expect(context.lineWidth).toBeGreaterThanOrEqual(BACKDROP_MIN_HALO_WIDTH_PX)
    expect(context.font).toContain(`${BACKDROP_WORLD_FONT_SIZE}px`)
  })

  it('takes the halo colour from the theme background, light or dark', () => {
    const light = fakeContext()
    const dark = fakeContext()

    pathogenNamesLayer.paint(paintContext(light.context))
    pathogenNamesLayer.paint(paintContext(dark.context, { background: '#141a21' }))

    expect(light.context.strokeStyle).toBe('#ffffff')
    expect(dark.context.strokeStyle).toBe('#141a21')
  })

  it('applies the theme ink opacity and restores the context alpha', () => {
    const { context, alphas } = fakeContext()

    pathogenNamesLayer.paint(paintContext(context))

    expect(alphas[0]).toBeCloseTo(BACKDROP_INK_OPACITY)
    expect(context.globalAlpha).toBe(1)
  })

  it('scales the halo width with the font size', () => {
    const { context } = fakeContext()

    pathogenNamesLayer.paint(
      paintContext(context, { viewport: { ...viewport, zoom: 2, width: 2000 } }),
    )

    expect(context.lineWidth).toBeCloseTo(
      BACKDROP_WORLD_FONT_SIZE * 2 * BACKDROP_HALO_WIDTH_RATIO,
    )
  })

  it('keeps a minimum halo width when the font shrinks', () => {
    const { context } = fakeContext()

    // Zoomed far out the mural font clamps at the readable minimum, whose halo
    // would otherwise be thinner than the floor.
    pathogenNamesLayer.paint(paintContext(context, { viewport: { ...viewport, zoom: 0.07 } }))

    expect(context.lineWidth).toBe(BACKDROP_MIN_HALO_WIDTH_PX)
    expect(context.font).toContain(`${BACKDROP_MIN_FONT_PX}px`)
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
      paintContext(context, { viewport: { ...viewport, zoom: 0.01 } }),
    )

    expect(context.strokeText).not.toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('falls back to the radial placement around the pinned node without live positions', () => {
    const { context } = fakeContext()

    // No NVL instance yet: the node map is empty and the clusters are unassigned.
    pathogenNamesLayer.paint(paintContext(context, { nodes: new Map() }))

    const { x, y } = paintedAt(context, landmark.name)
    // The name is centred below the pinned pathogen, clear of its own node.
    expect(x).toBeCloseTo(400, 0)
    expect(y).toBeGreaterThan(300 + BACKDROP_DEFAULT_NODE_WORLD_RADIUS)
  })

  it('moves the name clear of a neighbour parked where the radial label would go', () => {
    const { context } = fakeContext()
    // A gene one hop from the pathogen sits directly below it, exactly where the
    // radial (empty-cluster) placement would paint the name: world (0, 89) projects
    // to screen (400, 389) at this viewport.
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
      ['gene', { x: 0, y: 89, radius: 16 }],
    ])

    pathogenNamesLayer.paint(
      paintContext(context, {
        nodes,
        relationships: [{ source: 'p1', target: 'gene' }],
        clusters: new Map([['gene', 'p1']]),
      }),
    )

    const { x, y } = paintedAt(context, landmark.name)
    // The padded label box must not contain the gene's screen centre. The old radial
    // placement put the label centre exactly on it.
    const width = landmark.name.length * BACKDROP_WORLD_FONT_SIZE * 0.55
    const halfWidth = width / 2 + 4
    const halfHeight = (BACKDROP_WORLD_FONT_SIZE * 1.15) / 2 + 4
    const insideBox =
      x - halfWidth < 400 && 400 < x + halfWidth && y - halfHeight < 389 && 389 < y + halfHeight
    expect(insideBox).toBe(false)
  })

  it('eases label movement across paints instead of teleporting with the layout', () => {
    const { context } = fakeContext()
    const smoother = createLabelSmoother()
    const settledNodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
    ])

    smoother.beginFrame(viewport, 0)
    pathogenNamesLayer.paint(paintContext(context, { smoother, nodes: settledNodes }))
    const first = paintedAt(context, landmark.name)

    // The layout drags the cluster 2000 world units down between frames while the
    // viewport stays put: the label eases toward the new target instead of jumping
    // the full distance at once.
    const movedNodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 2000, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
    ])
    smoother.beginFrame(viewport, 16)
    context.fillText.mockClear()
    pathogenNamesLayer.paint(paintContext(context, { smoother, nodes: movedNodes }))
    const second = paintedAt(context, landmark.name)

    expect(second.y).toBeGreaterThan(first.y)
    expect(second.y).toBeLessThan(first.y + 2000)
  })

  it('paints every pinned name at a readable font size', () => {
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

  it('fades a name a node sits on toward the floor without ever hiding it', () => {
    // Discover where the clear name lands, so the covering node can be parked
    // exactly on it (world = screen - viewport centre at zoom 1, pan 0).
    const clear = fakeContext()
    pathogenNamesLayer.paint(paintContext(clear.context))
    const spot = paintedAt(clear.context, landmark.name)
    const coveredNodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
      [
        'stray',
        {
          x: spot.x - viewport.width / 2,
          y: spot.y - viewport.height / 2,
          radius: 1000,
        },
      ],
    ])

    // The covering paint uses a fresh smoother, so the fade target applies at once.
    const { context, alphas } = fakeContext()
    pathogenNamesLayer.paint(paintContext(context, { nodes: coveredNodes }))

    // The name is still painted, faded to the floor but never invisible.
    expect(context.fillText).toHaveBeenCalledWith(landmark.name, expect.any(Number), expect.any(Number))
    expect(alphas[0]).toBeCloseTo(BACKDROP_INK_OPACITY * BACKDROP_LABEL_ALPHA_FLOOR)
    expect(alphas[0]).toBeGreaterThan(0)
  })

  it('eases a covered name back to full alpha once the layout moves the node away', () => {
    const { context, alphas } = fakeContext()
    const smoother = createLabelSmoother()
    const clear = fakeContext()
    pathogenNamesLayer.paint(paintContext(clear.context))
    const spot = paintedAt(clear.context, landmark.name)
    const coveredNodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
      ['stray', { x: spot.x - 400, y: spot.y - 300, radius: 1000 }],
    ])
    const clearNodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: BACKDROP_DEFAULT_NODE_WORLD_RADIUS }],
    ])

    // Frame 0: the node covers the name, so it starts at the fade floor.
    smoother.beginFrame(viewport, 0)
    pathogenNamesLayer.paint(paintContext(context, { nodes: coveredNodes, smoother }))
    expect(alphas[0]).toBeCloseTo(BACKDROP_INK_OPACITY * fadedAlpha(1))

    // One frame later the layout has moved the node away: the alpha recovers
    // gradually instead of snapping straight back to full strength.
    smoother.beginFrame(viewport, 16)
    context.fillText.mockClear()
    pathogenNamesLayer.paint(paintContext(context, { nodes: clearNodes, smoother }))
    expect(alphas[1]).toBeGreaterThan(BACKDROP_INK_OPACITY * BACKDROP_LABEL_ALPHA_FLOOR)
    expect(alphas[1]).toBeLessThan(BACKDROP_INK_OPACITY)

    // After enough settling frames the name is back at its normal alpha.
    for (let frame = 2; frame <= 40; frame += 1) {
      smoother.beginFrame(viewport, frame * 16)
      context.fillText.mockClear()
      pathogenNamesLayer.paint(paintContext(context, { nodes: clearNodes, smoother }))
    }
    expect(alphas[alphas.length - 1]).toBeGreaterThan(BACKDROP_INK_OPACITY * 0.9)
  })
})
