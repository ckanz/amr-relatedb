import { describe, expect, it } from 'vitest'
import type { GraphNode } from '../../types/amr'
import { computePathogenPinMap } from '../pathogenAnchors'
import {
  BACKDROP_FADE_END_ZOOM,
  BACKDROP_GLYPH_WIDTH_RATIO,
  BACKDROP_MAX_FONT_PX,
  BACKDROP_MIN_FONT_PX,
  BACKDROP_WORLD_FONT_SIZE,
  backdropFontSizePx,
  backdropInkAlpha,
  collectBackdropLandmarks,
  estimateLabelWidth,
  layoutToClientPosition,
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
    const nodes = [node('p1', 'Alpha'), node('p2', 'Beta'), gene('g1')]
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

describe('estimateLabelWidth', () => {
  it('estimates the width from glyph count and font size', () => {
    expect(estimateLabelWidth('abc', 10)).toBe(3 * 10 * BACKDROP_GLYPH_WIDTH_RATIO)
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
