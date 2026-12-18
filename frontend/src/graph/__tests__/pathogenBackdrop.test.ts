import { describe, expect, it } from 'vitest'
import { DEFAULT_QUERY_FILTERS, type GraphNode, type GraphRel } from '../../types/amr'
import { computePathogenPinMap } from '../pathogenAnchors'
import {
  BACKDROP_CARD_WORLD_WIDTH,
  BACKDROP_COMPACT_SUBTITLE_MAX_WIDTH,
  BACKDROP_FADE_END_ZOOM,
  BACKDROP_SUBTITLE_FONT_SIZE,
  BACKDROP_GLYPH_WIDTH_RATIO,
  backdropInkAlpha,
  backdropSemanticMode,
  collectBackdropLandmarks,
  decorateBackdropLandmark,
  estimateLabelWidth,
  formatResistomeSubtitle,
  formatSignatureGenes,
  layoutResistomeFieldCard,
  layoutToClientPosition,
  type BackdropLandmark,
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

    expect(collectBackdropLandmarks(nodes, pinMap)).toMatchObject([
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

    expect(collectBackdropLandmarks(nodes, pinMap)).toMatchObject([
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

describe('CARD resistome metadata', () => {
  const relationship = (
    id: string,
    type: string,
    from: string,
    to: string,
    properties: Record<string, unknown> = {},
  ): GraphRel => ({ id, type, from, to, properties })

  it('derives visible/total breadth, distinct DrugClasses, plasmid share, and active signatures', () => {
    const pathogen: GraphNode = {
      id: 'p1',
      label: 'Pathogen',
      properties: {
        name: 'Klebsiella pneumoniae',
        isPriority: true,
        geneCount: 42,
        drugClassCount: 9,
        plasmidGeneCount: 16,
      },
    }
    const nodes = new Map<string, GraphNode>([
      ['p1', pathogen],
      ['g1', { id: 'g1', label: 'ResistanceGene', properties: { name: 'KPC-2' } }],
      ['g2', { id: 'g2', label: 'ResistanceGene', properties: { shortName: 'OXA-48', name: 'Oxacillinase' } }],
      ['d1', { id: 'd1', label: 'DrugClass', properties: { name: 'Carbapenem' } }],
      ['d2', { id: 'd2', label: 'DrugClass', properties: { name: 'Cephalosporin' } }],
    ])
    const relationships = new Map<string, GraphRel>([
      ['h1', relationship('h1', 'HARBORS', 'p1', 'g1', {
        perfectPct: 11.5,
        perfectPlasmidPct: 8,
        strictVariantPct: 20,
        strictVariantPlasmidPct: 0,
      })],
      ['h2', relationship('h2', 'HARBORS', 'p1', 'g2', {
        perfectPct: 4,
        perfectPlasmidPct: 0,
        strictVariantPct: 5,
        strictVariantPlasmidPct: 7,
      })],
      ['c1', relationship('c1', 'CONFERS_RESISTANCE_TO', 'g1', 'd1')],
      ['c2', relationship('c2', 'CONFERS_RESISTANCE_TO', 'g1', 'd2')],
      // Duplicate paths to a DrugClass must not inflate the distinct count.
      ['c3', relationship('c3', 'CONFERS_RESISTANCE_TO', 'g2', 'd1')],
    ])

    const [landmark] = collectBackdropLandmarks(
      nodes,
      new Map([['p1', { x: 0, y: 0 }]]),
      relationships,
      { ...DEFAULT_QUERY_FILTERS, priorityOnly: false, minPrevalence: 0 },
    )

    expect(landmark.resistome).toMatchObject({
      isPriority: true,
      priorityLabel: 'WHO Priority',
      visibleGeneCount: 2,
      totalGeneCount: 42,
      visibleDrugClassCount: 2,
      totalDrugClassCount: 9,
      visibleHarborsCount: 2,
      visiblePlasmidCount: 1,
      totalPlasmidGeneCount: 16,
      plasmidPercentage: 50,
    })
    expect(landmark.resistome?.signatureGenes).toEqual([
      { id: 'g1', name: 'KPC-2', prevalence: 11.5 },
      { id: 'g2', name: 'OXA-48', prevalence: 4 },
    ])
    expect(formatResistomeSubtitle(landmark.resistome)).toBe(
      'WHO Priority · 2/42 genes · 2/9 drug classes · 50% plasmid',
    )
    expect(formatSignatureGenes(landmark.resistome)).toBe(
      'Signature: KPC-2 (11.5%), OXA-48 (4.0%)',
    )

    const [strict] = collectBackdropLandmarks(
      nodes,
      new Map([['p1', { x: 0, y: 0 }]]),
      relationships,
      {
        ...DEFAULT_QUERY_FILTERS,
        priorityOnly: false,
        minPrevalence: 0,
        includeStrictVariants: true,
      },
    )
    expect(strict.resistome?.visiblePlasmidCount).toBe(1)
    expect(strict.resistome?.signatureGenes.map((gene) => gene.prevalence)).toEqual([20, 5])
  })

  it('uses defensive total-property fallbacks for a zero-edge pathogen', () => {
    const nodes = new Map<string, GraphNode>([
      ['p1', {
        id: 'p1',
        label: 'Pathogen',
        properties: {
          name: 'Zero Edge',
          isPriority: true,
          geneCount: 42,
          drugClassCount: 9,
          plasmidGeneCount: 16,
        },
      }],
    ])

    const [landmark] = collectBackdropLandmarks(nodes, new Map([['p1', { x: 0, y: 0 }]]))

    expect(landmark.resistome).toMatchObject({
      visibleGeneCount: 0,
      totalGeneCount: 42,
      visibleDrugClassCount: 0,
      totalDrugClassCount: 9,
      visibleHarborsCount: 0,
      visiblePlasmidCount: 0,
      totalPlasmidGeneCount: 16,
      signatureGenes: [],
    })
    expect(landmark.resistome?.plasmidPercentage).toBeCloseTo((16 / 42) * 100)
    expect(formatSignatureGenes(landmark.resistome)).toBe('Signature: none in active view')
  })
})

describe('semantic zoom and field-card layout', () => {
  it('switches between compact overviews/crowded rings and detailed field cards', () => {
    expect(backdropSemanticMode(viewport({ zoom: 0.4 }), 1, true)).toBe('compact')
    expect(backdropSemanticMode(viewport({ zoom: 1 }), 7, true)).toBe('compact')
    expect(backdropSemanticMode(viewport({ zoom: 1 }), 6, true)).toBe('field-card')
    expect(backdropSemanticMode(viewport({ zoom: 0.6 }), 2, false)).toBe('compact')
    expect(backdropSemanticMode(viewport({ zoom: 0.9 }), 2, false)).toBe('field-card')
    expect(backdropSemanticMode(viewport({ zoom: 0.8, devicePixelRatio: 2 }), 1, true)).toBe('compact')
  })

  it('wraps and truncates multiline card text to its measured inner width', () => {
    const landmark: BackdropLandmark = {
      id: 'p1',
      name: 'An exceptionally long pathogen name that cannot fit on one card line',
      x: 0,
      y: 0,
      resistome: {
        hasResistomeData: true,
        isPriority: true,
        priorityLabel: 'WHO Priority',
        visibleGeneCount: 3,
        totalGeneCount: 42,
        visibleDrugClassCount: 3,
        totalDrugClassCount: 9,
        visibleHarborsCount: 3,
        visiblePlasmidCount: 1,
        totalPlasmidGeneCount: 16,
        plasmidPercentage: 33.3,
        signatureGenes: [
          { id: 'g1', name: 'Extremely long signature gene one', prevalence: 11.5 },
          { id: 'g2', name: 'Extremely long signature gene two', prevalence: 4 },
          { id: 'g3', name: 'Extremely long signature gene three', prevalence: 2 },
        ],
      },
    }

    const card = layoutResistomeFieldCard(landmark, estimateLabelWidth)
    const innerWidth = card.width - card.padding * 2
    expect(card.width).toBe(BACKDROP_CARD_WORLD_WIDTH)
    expect(card.titleLines).toHaveLength(2)
    expect(card.signatureLines).toHaveLength(2)
    expect([...card.titleLines, ...card.signatureLines].join('')).toContain('…')
    for (const line of [card.breadthLine, card.plasmidLine, ...card.titleLines, ...card.signatureLines]) {
      const fontSize = card.titleLines.includes(line) ? 26 : 16
      expect(estimateLabelWidth(line, fontSize)).toBeLessThanOrEqual(innerWidth)
    }

    const decoration = decorateBackdropLandmark(landmark, estimateLabelWidth)
    expect(decoration.width).toBeGreaterThanOrEqual(card.width)
    expect(decoration.height).toBeGreaterThanOrEqual(card.height)
    expect(
      estimateLabelWidth(decoration.subtitle, BACKDROP_SUBTITLE_FONT_SIZE),
    ).toBeLessThanOrEqual(BACKDROP_COMPACT_SUBTITLE_MAX_WIDTH)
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
