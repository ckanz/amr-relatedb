import { describe, expect, it, vi } from 'vitest'
import type { GraphNode } from '../../types/amr'
import { computePathogenPinMap } from '../pathogenAnchors'
import { toNvlNode } from '../nvlStyling'
import {
  BACKDROP_FADE_END_ZOOM,
  BACKDROP_GLYPH_WIDTH_RATIO,
  BACKDROP_LABEL_HEIGHT_RATIO,
  BACKDROP_LABEL_PADDING_PX,
  BACKDROP_MAX_FONT_PX,
  BACKDROP_MIN_FONT_PX,
  BACKDROP_NODE_WORLD_RADIUS,
  BACKDROP_WORLD_FONT_SIZE,
  backdropFitFontSizePx,
  backdropFontSizePx,
  backdropInkAlpha,
  collectBackdropLandmarks,
  estimateLabelWidth,
  layoutToClientPosition,
  paintPathogenBackdrop,
  type BackdropViewport,
} from '../pathogenBackdrop'

const viewport = (overrides: Partial<BackdropViewport> = {}): BackdropViewport => ({
  zoom: 1,
  panX: 0,
  panY: 0,
  width: 800,
  height: 600,
  devicePixelRatio: 1,
  ...overrides,
})

const node = (id: string, name: unknown): GraphNode => ({
  id,
  label: 'Pathogen',
  properties: { name },
})

const gene = (id: string): GraphNode => ({
  id,
  label: 'ResistanceGene',
  properties: { name: id },
})

function fakeContext() {
  return {
    clearRect: vi.fn(),
    setTransform: vi.fn(),
    fillText: vi.fn(),
    font: '',
    textAlign: '',
    textBaseline: '',
    fillStyle: '',
    globalAlpha: 1,
  }
}

/** Mirrors the painter's collision box so tests can assert labels stay apart. */
function labelBox(name: string, centerX: number, centerY: number, fontSize: number) {
  const width = estimateLabelWidth(name, fontSize)
  const height = fontSize * BACKDROP_LABEL_HEIGHT_RATIO
  const halfWidth = width / 2 + BACKDROP_LABEL_PADDING_PX / 2
  const halfHeight = height / 2 + BACKDROP_LABEL_PADDING_PX / 2

  return {
    left: centerX - halfWidth,
    right: centerX + halfWidth,
    top: centerY - halfHeight,
    bottom: centerY + halfHeight,
  }
}

function overlaps(
  a: ReturnType<typeof labelBox>,
  b: ReturnType<typeof labelBox>,
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

describe('collectBackdropLandmarks', () => {
  it('collects names and positions for every visible pinned pathogen', () => {
    const nodes = new Map<string, GraphNode>([
      ['p1', node('p1', 'Klebsiella pneumoniae')],
      ['p2', node('p2', 'Escherichia coli')],
    ])
    const pinMap = new Map([
      ['p2', { x: 380, y: 0 }],
      ['p1', { x: -380, y: 0 }],
    ])

    expect(collectBackdropLandmarks(nodes, pinMap)).toEqual([
      { id: 'p2', name: 'Escherichia coli', x: 380, y: 0 },
      { id: 'p1', name: 'Klebsiella pneumoniae', x: -380, y: 0 },
    ])
  })

  it('skips pin positions whose node is no longer visible and falls back to the id', () => {
    const nodes = new Map<string, GraphNode>([['p1', node('p1', 42)]])
    const pinMap = new Map<string, { x: number; y: number }>([
      ['p1', { x: 0, y: 0 }],
      ['hidden', { x: 380, y: 0 }],
    ])

    expect(collectBackdropLandmarks(nodes, pinMap)).toEqual([
      { id: 'p1', name: 'p1', x: 0, y: 0 },
    ])
  })

  it('mirrors computePathogenPinMap output for a real graph', () => {
    const nodes = [
      node('p1', 'Alpha'),
      node('p2', 'Beta'),
      gene('g1'),
    ]
    const pinMap = computePathogenPinMap(nodes, true)
    const visible = new Map(nodes.map((graphNode) => [graphNode.id, graphNode]))

    expect(collectBackdropLandmarks(visible, pinMap).map((landmark) => landmark.name)).toEqual([
      'Alpha',
      'Beta',
    ])
  })
})

describe('layoutToClientPosition', () => {
  it('uses NVL layout-to-screen formula with pan, zoom, and device pixel ratio', () => {
    expect(layoutToClientPosition(100, -50, viewport({ zoom: 2, panX: 10, panY: -20 }))).toEqual({
      x: (100 - 10) * 2 + 400,
      y: (-50 + 20) * 2 + 300,
    })
  })

  it('divides device-pixel zoom by the device pixel ratio', () => {
    expect(
      layoutToClientPosition(100, 0, viewport({ zoom: 2, devicePixelRatio: 2, width: 100 })),
    ).toEqual({ x: 100 + 50, y: 300 })
  })
})

describe('backdropFontSizePx', () => {
  it('scales the world font size by the CSS zoom', () => {
    expect(backdropFontSizePx(viewport({ zoom: 0.5 }))).toBe(BACKDROP_WORLD_FONT_SIZE * 0.5)
  })

  it('clamps the font size to readable and restrained bounds', () => {
    expect(backdropFontSizePx(viewport({ zoom: 0.01 }))).toBe(BACKDROP_MIN_FONT_PX)
    expect(backdropFontSizePx(viewport({ zoom: 20 }))).toBe(BACKDROP_MAX_FONT_PX)
  })
})

describe('backdropFitFontSizePx', () => {
  const ring = (count: number, name: string) =>
    Array.from({ length: count }, (_, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / count
      return {
        id: `p${index}`,
        name,
        x: 380 * Math.cos(angle),
        y: 380 * Math.sin(angle),
      }
    })

  it('keeps the large viewport size for a single landmark', () => {
    const landmarks = [{ id: 'p1', name: 'Klebsiella pneumoniae', x: 0, y: -380 }]

    expect(backdropFitFontSizePx(landmarks, viewport())).toBe(BACKDROP_WORLD_FONT_SIZE)
  })

  it('fits the widest name into the angular sector between neighbours', () => {
    const landmarks = ring(8, 'Klebsiella pneumoniae')
    const separation = 2 * 380 * Math.sin(Math.PI / 8)
    const expected =
      (separation - BACKDROP_LABEL_PADDING_PX) /
      ('Klebsiella pneumoniae'.length * BACKDROP_GLYPH_WIDTH_RATIO)

    expect(backdropFitFontSizePx(landmarks, viewport())).toBeCloseTo(expected)
    expect(backdropFitFontSizePx(landmarks, viewport())).toBeLessThan(
      backdropFontSizePx(viewport()),
    )
  })

  it('scales the fitted size with zoom before clamping', () => {
    const landmarks = ring(8, 'Klebsiella pneumoniae')
    const separationAtZoom = (zoom: number) =>
      (2 * 380 * zoom * Math.sin(Math.PI / 8) - BACKDROP_LABEL_PADDING_PX) /
      ('Klebsiella pneumoniae'.length * BACKDROP_GLYPH_WIDTH_RATIO)

    const zoomed = backdropFitFontSizePx(landmarks, viewport({ zoom: 2 }))

    expect(zoomed).toBeCloseTo(separationAtZoom(2))
    expect(zoomed).toBeGreaterThan(backdropFitFontSizePx(landmarks, viewport()) * 1.9)
    expect(zoomed).toBeLessThanOrEqual(backdropFontSizePx(viewport({ zoom: 2 })))
  })
})

describe('BACKDROP_NODE_WORLD_RADIUS', () => {
  it('matches the NVL radius of a pinned priority pathogen', () => {
    const pathogen = toNvlNode({
      id: 'p1',
      label: 'Pathogen',
      properties: { isPriority: true },
    })

    expect(pathogen.size).toBe(BACKDROP_NODE_WORLD_RADIUS)
  })
})

describe('backdropInkAlpha', () => {
  it('fades names out below the fade-start zoom and hides them at the fade end', () => {
    expect(backdropInkAlpha(viewport({ zoom: 0.5 }))).toBe(1)
    expect(backdropInkAlpha(viewport({ zoom: BACKDROP_FADE_END_ZOOM }))).toBe(0)
    expect(backdropInkAlpha(viewport({ zoom: BACKDROP_FADE_END_ZOOM / 2 }))).toBe(0)
    expect(backdropInkAlpha(viewport({ zoom: 0.1 }))).toBeGreaterThan(0)
    expect(backdropInkAlpha(viewport({ zoom: 0.1 }))).toBeLessThan(1)
  })
})

describe('paintPathogenBackdrop', () => {
  it('clears the canvas and paints one muted name per landmark', () => {
    const ctx = fakeContext()
    const landmarks = [
      { id: 'p1', name: 'Klebsiella pneumoniae', x: -380, y: 0 },
      { id: 'p2', name: 'Escherichia coli', x: 380, y: 0 },
    ]

    paintPathogenBackdrop(ctx as unknown as CanvasRenderingContext2D, landmarks, viewport())

    expect(ctx.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0)
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(ctx.fillText).toHaveBeenCalledTimes(2)
    const calls = ctx.fillText.mock.calls.map(([text]) => text)
    expect(calls).toEqual(['Klebsiella pneumoniae', 'Escherichia coli'])
    expect(ctx.font).toContain(`${backdropFitFontSizePx(landmarks, viewport())}px`)
  })

  it('offsets names outward from the ring center and scales them with zoom', () => {
    const ctx = fakeContext()
    const landmarks = [{ id: 'p1', name: 'Top pathogen', x: 0, y: -380 }]

    paintPathogenBackdrop(ctx as unknown as CanvasRenderingContext2D, landmarks, viewport())

    // The name sits above the node (outward from the ring center), not on top of it.
    const [, x, y] = ctx.fillText.mock.calls[0] as [string, number, number]
    expect(x).toBe(400)
    expect(y).toBeLessThan(300)

    const zoomed = fakeContext()
    paintPathogenBackdrop(
      zoomed as unknown as CanvasRenderingContext2D,
      landmarks,
      viewport({ zoom: 2 }),
    )
    const [, , zoomedY] = zoomed.fillText.mock.calls[0] as [string, number, number]
    expect(zoomedY).toBeLessThan(y)
  })

  it('places a lone centered pathogen name below its node', () => {
    const ctx = fakeContext()
    const landmarks = [{ id: 'p1', name: 'Only pathogen', x: 0, y: 0 }]

    paintPathogenBackdrop(ctx as unknown as CanvasRenderingContext2D, landmarks, viewport())

    const [, x, y] = ctx.fillText.mock.calls[0] as [string, number, number]
    expect(x).toBe(400)
    expect(y).toBeGreaterThan(300)
  })

  it('skips names entirely at very low zoom after clearing', () => {
    const ctx = fakeContext()
    const landmarks = [{ id: 'p1', name: 'Klebsiella pneumoniae', x: 0, y: -380 }]

    paintPathogenBackdrop(
      ctx as unknown as CanvasRenderingContext2D,
      landmarks,
      viewport({ zoom: BACKDROP_FADE_END_ZOOM / 2 }),
    )

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(ctx.fillText).not.toHaveBeenCalled()
  })

  it('keeps every name clear of the others for a large comparison', () => {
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
    const ctx = fakeContext()
    const vp = viewport({ width: 800, height: 600 })

    paintPathogenBackdrop(ctx as unknown as CanvasRenderingContext2D, landmarks, vp)

    const fontSize = backdropFitFontSizePx(landmarks, vp)
    const boxes = ctx.fillText.mock.calls.map(([name, x, y]) =>
      labelBox(name, x, y, fontSize),
    )
    expect(boxes).toHaveLength(names.length)
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(overlaps(boxes[i], boxes[j])).toBe(false)
      }
    }
  })

  it('pushes unusually long names outward until they no longer overlap', () => {
    const names = Array.from(
      { length: 8 },
      (_, index) => `A pathogen name that is deliberately far too long for the ring ${index}`,
    )
    const landmarks = names.map((name, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / names.length
      return { id: `p${index}`, name, x: 380 * Math.cos(angle), y: 380 * Math.sin(angle) }
    })
    const ctx = fakeContext()
    const vp = viewport({ width: 800, height: 600 })

    paintPathogenBackdrop(ctx as unknown as CanvasRenderingContext2D, landmarks, vp)

    const fontSize = backdropFitFontSizePx(landmarks, vp)
    expect(fontSize).toBe(BACKDROP_MIN_FONT_PX)
    const boxes = ctx.fillText.mock.calls.map(([name, x, y]) =>
      labelBox(name, x, y, fontSize),
    )
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(overlaps(boxes[i], boxes[j])).toBe(false)
      }
    }
  })

  it('paints nothing but still clears when there are no landmarks', () => {
    const ctx = fakeContext()

    paintPathogenBackdrop(ctx as unknown as CanvasRenderingContext2D, [], viewport())

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(ctx.fillText).not.toHaveBeenCalled()
  })

  it('restores the context alpha after painting', () => {
    const ctx = fakeContext()

    paintPathogenBackdrop(
      ctx as unknown as CanvasRenderingContext2D,
      [{ id: 'p1', name: 'Alpha', x: 0, y: -380 }],
      viewport(),
    )

    expect(ctx.globalAlpha).toBe(1)
    // Alpha is restored after painting so later draws are unaffected.
  })
})
