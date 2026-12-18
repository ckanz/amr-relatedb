// @vitest-environment jsdom
import '../../test/setupDom'
import { paintedLines } from '../../test/paintedText'

import { cleanup, render } from '@testing-library/react'
import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  backdropFontSizeForPathogenCount,
  type BackdropLandmark,
  type BackdropResistome,
} from '../../graph/pathogenBackdrop'
import type { BackdropNodeSnapshot } from '../../graph/backdrop/pipeline'
import type { BackdropRelationship } from '../../graph/backdrop/namePlacement'
import {
  GraphBackdrop,
  type GraphBackdropHandle,
  type GraphBackdropProps,
  type NvlViewportReader,
} from '../graph/GraphBackdrop'

const landmarks: BackdropLandmark[] = [
  { id: 'p1', name: 'Klebsiella pneumoniae', x: -380, y: 0 },
  { id: 'p2', name: 'Escherichia coli', x: 380, y: 0 },
]

const settledNodes = new Map<string, BackdropNodeSnapshot>([
  ['p1', { x: -380, y: 0, radius: 38 }],
  ['p2', { x: 380, y: 0, radius: 38 }],
])

const resistome = (overrides: Partial<BackdropResistome> = {}): BackdropResistome => ({
  hasResistomeData: true,
  isPriority: true,
  priorityLabel: 'Priority',
  visibleGeneCount: 1,
  totalGeneCount: 2,
  visibleDrugClassCount: 1,
  totalDrugClassCount: 1,
  visibleHarborsCount: 2,
  visiblePlasmidCount: 1,
  totalPlasmidGeneCount: 1,
  plasmidPercentage: 50,
  signatureGenes: [{ id: 'g1', name: 'KPC-2', prevalence: 11.5 }],
  ...overrides,
})

const richLandmark = (overrides: Partial<BackdropLandmark> = {}): BackdropLandmark => ({
  id: 'p1',
  name: 'Klebsiella pneumoniae',
  x: 0,
  y: 0,
  resistome: resistome(),
  ...overrides,
})

const singleSettledNode = new Map<string, BackdropNodeSnapshot>([
  ['p1', { x: 0, y: 0, radius: 38 }],
])

const fakeContext = () => {
  const context = {
    clearRect: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    strokeText: vi.fn(),
    // Records the font each text was last painted with, so tests can assert on sizes.
    fillText: vi.fn((text: string) => {
      context.fontByText.set(text, context.font)
    }),
    fontByText: new Map<string, string>(),
    measureText: vi.fn(() => ({ width: 0 })),
    font: '',
    textAlign: '',
    textBaseline: '',
    lineJoin: '',
    lineWidth: 0,
    strokeStyle: '',
    fillStyle: '',
    globalAlpha: 1,
  }
  return context
}

let context: ReturnType<typeof fakeContext>
const originalGetContext = HTMLCanvasElement.prototype.getContext

beforeEach(() => {
  context = fakeContext()
  // jsdom cannot produce a 2D context; substitute a recording fake for this suite.
  HTMLCanvasElement.prototype.getContext = ((contextId: unknown) =>
    contextId === '2d' ? (context as unknown as CanvasRenderingContext2D) : null) as typeof originalGetContext
})

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext
  cleanup()
})

type Props = Omit<GraphBackdropProps, 'ref'>

function renderBackdrop(
  getViewport: NvlViewportReader,
  overrides: Partial<Props> = {},
  onRender?: () => void,
) {
  let handle: GraphBackdropHandle | null = null
  const props: Props = {
    landmarks,
    getViewport,
    getNodes: () => settledNodes,
    relationships: [] as BackdropRelationship[],
    placementKey: 'map-1',
    ...overrides,
  }
  const element = (next: Props) => {
    const backdrop = (
      <GraphBackdrop
        ref={(latest) => {
          handle = latest
        }}
        {...next}
      />
    )
    return onRender === undefined
      ? backdrop
      : <Profiler id="graph-backdrop" onRender={onRender}>{backdrop}</Profiler>
  }
  const { container, rerender } = render(element(props))
  const canvas = container.querySelector<HTMLCanvasElement>('canvas.graph-backdrop')
  if (canvas === null) {
    throw new Error('The backdrop canvas was not rendered')
  }

  return {
    canvas,
    handle: () => handle,
    rerender: (next: Partial<Props>) => rerender(element({ ...props, ...next })),
  }
}

function giveSize(canvas: HTMLCanvasElement, width: number, height: number): void {
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => height })
}

const paintedNames = () => paintedLines(context.fillText.mock.calls)
/** CSS-pixel font size the given text was last painted at. */
const paintedFontSize = (text: string) =>
  Number(context.fontByText.get(text)?.match(/ ([\d.]+)px/)?.[1])
/** World-space title size for a map with one pinned pathogen. */
const SINGLE_TITLE_SIZE = backdropFontSizeForPathogenCount(1)
const paintedPosition = (name: string) => {
  const call = (context.fillText.mock.calls as unknown as Array<[string, number, number]>).find(
    ([text]) => text === name,
  )
  if (call === undefined) {
    throw new Error(`The name "${name}" was not painted`)
  }
  return { x: call[1], y: call[2] }
}

describe('GraphBackdrop', () => {
  it('renders a hidden backdrop canvas that never intercepts pointers', () => {
    const { canvas } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))

    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(canvas.className).toBe('graph-backdrop')
  })

  it('paints the grid right away but no names until the layout settles', () => {
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))
    giveSize(canvas, 800, 600)

    handle()?.repaint()

    expect(context.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0)
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(context.stroke).toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
    expect(canvas.width).toBe(800)
    expect(canvas.height).toBe(600)
  })

  it('paints every landmark name once the layout has settled', () => {
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))
    giveSize(canvas, 800, 600)

    handle()?.settle()

    expect(paintedNames()).toEqual(['Klebsiella pneumoniae', 'Escherichia coli'])
    // Titles shrink as more pathogens share the map.
    expect(paintedFontSize('Escherichia coli')).toBeCloseTo(backdropFontSizeForPathogenCount(2))
    expect(backdropFontSizeForPathogenCount(2)).toBeLessThan(SINGLE_TITLE_SIZE)
  })

  it('keeps the compact title and one-line subtitle at every zoom level', () => {
    let viewport = { zoom: 1, panX: 0, panY: 0 }
    const { canvas, handle } = renderBackdrop(() => viewport, {
      landmarks: [richLandmark()],
      getNodes: () => singleSettledNode,
    })
    giveSize(canvas, 800, 600)

    handle()?.settle()

    expect(context.fill).not.toHaveBeenCalled()
    expect(paintedNames()).toEqual([
      'Klebsiella pneumoniae',
      'Priority · harbors 2 genes · resists 1 drug class · 50% plasmid-borne',
    ])
    // A lone pathogen gets the largest title, scaled by the zoom like a map label.
    expect(paintedFontSize('Klebsiella pneumoniae')).toBeCloseTo(SINGLE_TITLE_SIZE)

    context.fillText.mockClear()
    viewport = { zoom: 0.4, panX: 0, panY: 0 }
    handle()?.repaint()

    expect(context.fill).not.toHaveBeenCalled()
    expect(paintedNames()).toEqual([
      'Klebsiella pneumoniae',
      'Priority · harbors 2 genes · resists 1 drug class · 50% plasmid-borne',
    ])
    expect(paintedFontSize('Klebsiella pneumoniae')).toBeCloseTo(SINGLE_TITLE_SIZE * 0.4)
    // The subtitle keeps its proportion to the title.
    expect(paintedFontSize('Priority') / paintedFontSize('Klebsiella pneumoniae')).toBeCloseTo(
      28 / 64,
    )
  })

  it('keeps compact labels in CSS pixels at high device pixel ratios', () => {
    const originalRatio = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    try {
      let viewport = { zoom: 0.8, panX: 0, panY: 0 }
      const { canvas, handle } = renderBackdrop(() => viewport, {
        landmarks: [richLandmark()],
        getNodes: () => singleSettledNode,
      })
      giveSize(canvas, 800, 600)

      handle()?.settle()
      // 0.8 device-pixel zoom / DPR 2 = 0.4 CSS zoom.
      expect(context.fill).not.toHaveBeenCalled()
      expect(paintedNames()).toEqual([
        'Klebsiella pneumoniae',
        'Priority · harbors 2 genes · resists 1 drug class · 50% plasmid-borne',
      ])
      expect(paintedFontSize('Klebsiella pneumoniae')).toBeCloseTo(SINGLE_TITLE_SIZE * 0.4)

      context.fillText.mockClear()
      viewport = { zoom: 1.8, panX: 0, panY: 0 }
      handle()?.repaint()
      // 1.8 / 2 = 0.9 CSS zoom keeps the same compact label.
      expect(context.fill).not.toHaveBeenCalled()
      expect(paintedNames()).toEqual([
        'Klebsiella pneumoniae',
        'Priority · harbors 2 genes · resists 1 drug class · 50% plasmid-borne',
      ])
      expect(paintedFontSize('Klebsiella pneumoniae')).toBeCloseTo(SINGLE_TITLE_SIZE * 0.9)
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        value: originalRatio,
      })
    }
  })

  it('keeps zero-edge fallback subtitles informative without card rendering', () => {
    const zeroEdge = resistome({
      visibleGeneCount: 0,
      totalGeneCount: 42,
      visibleDrugClassCount: 0,
      totalDrugClassCount: 9,
      visibleHarborsCount: 0,
      visiblePlasmidCount: 0,
      totalPlasmidGeneCount: 16,
      plasmidPercentage: (16 / 42) * 100,
      signatureGenes: [],
    })
    const longName = 'An exceptionally long pathogen name that stays one compact label'
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      landmarks: [richLandmark({ name: longName, resistome: zeroEdge })],
      getNodes: () => singleSettledNode,
    })
    giveSize(canvas, 800, 600)

    handle()?.settle()

    expect(context.fill).not.toHaveBeenCalled()
    expect(paintedNames()).toEqual([
      longName,
      'Priority · harbors 42 genes · resists 9 drug classes · 38% plasmid-borne',
    ])
  })

  it('refreshes metadata once without moving the label or rendering on later pan/zoom', () => {
    const initial = richLandmark()
    const onRender = vi.fn()
    const { canvas, handle, rerender } = renderBackdrop(
      () => ({ zoom: 1, panX: 0, panY: 0 }),
      {
        landmarks: [initial],
        getNodes: () => singleSettledNode,
      },
      onRender,
    )
    giveSize(canvas, 800, 600)
    handle()?.settle()
    const before = paintedPosition('Klebsiella pneumoniae')
    onRender.mockClear()

    rerender({
      landmarks: [richLandmark({
        resistome: resistome({ visibleGeneCount: 2, totalGeneCount: 3 }),
      })],
    })

    expect(onRender).toHaveBeenCalledTimes(1)
    expect(paintedNames()).toContain('Priority · harbors 3 genes · resists 1 drug class · 50% plasmid-borne')
    expect(paintedPosition('Klebsiella pneumoniae')).toEqual(before)

    // The refreshed decoration is cached back into the settled placement. Later
    // imperative frames neither re-measure text nor cause a React render.
    context.measureText.mockClear()
    onRender.mockClear()
    handle()?.repaint({ zoom: 2, panX: 100, panY: 50 })
    handle()?.repaint({ zoom: 1, panX: 0, panY: 0 })
    expect(context.measureText).not.toHaveBeenCalled()
    expect(onRender).not.toHaveBeenCalled()
  })

  it('never moves names on its own: later settles, node moves, and visibility keep them', () => {
    const nodes = new Map(settledNodes)
    const { canvas, handle, rerender } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      getNodes: () => nodes,
    })
    giveSize(canvas, 800, 600)
    handle()?.settle()
    const before = paintedPosition('Escherichia coli')

    // The layout reruns (e.g. after a layer toggle) and moves every node, and the
    // visible relationships change, but the map is the same: names stay put.
    nodes.set('p2', { x: 900, y: 400, radius: 38 })
    rerender({ relationships: [{ source: 'p1', target: 'p2' }] })
    handle()?.settle()
    context.fillText.mockClear()
    handle()?.repaint()

    expect(paintedPosition('Escherichia coli')).toEqual(before)
  })

  it('hides a hidden pathogen’s name without moving the others', () => {
    const { canvas, handle, rerender } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))
    giveSize(canvas, 800, 600)
    handle()?.settle()
    const before = paintedPosition('Klebsiella pneumoniae')
    context.fillText.mockClear()

    rerender({ landmarks: [landmarks[0]] })

    expect(paintedNames()).toEqual(['Klebsiella pneumoniae'])
    expect(paintedPosition('Klebsiella pneumoniae')).toEqual(before)
  })

  it('hides names for a new map until its layout settles, then places them again', () => {
    const nodes = new Map(settledNodes)
    const { canvas, handle, rerender } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      getNodes: () => nodes,
    })
    giveSize(canvas, 800, 600)
    handle()?.settle()
    const before = paintedPosition('Escherichia coli')
    context.fillText.mockClear()

    nodes.set('p2', { x: 900, y: 400, radius: 38 })
    rerender({ placementKey: 'map-2' })
    expect(context.fillText).not.toHaveBeenCalled()

    handle()?.settle()
    expect(paintedPosition('Escherichia coli')).not.toEqual(before)
  })

  it('pans and scales names exactly with the viewport, like map text', () => {
    let viewport = { zoom: 1, panX: 0, panY: 0 }
    const { canvas, handle } = renderBackdrop(() => viewport)
    giveSize(canvas, 800, 600)
    handle()?.settle()
    const before = paintedPosition('Escherichia coli')
    context.fillText.mockClear()

    viewport = { zoom: 2, panX: 0, panY: 0 }
    handle()?.repaint()
    const after = paintedPosition('Escherichia coli')

    // Distances from the viewport centre double with the zoom.
    expect(after.x - 400).toBeCloseTo((before.x - 400) * 2)
    expect(after.y - 300).toBeCloseTo((before.y - 300) * 2)
  })

  it('uses an explicit viewport snapshot before NVL commits the new pan and zoom', () => {
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    const { canvas, handle } = renderBackdrop(getViewport)
    giveSize(canvas, 800, 600)
    getViewport.mockClear()

    handle()?.repaint({ zoom: 2, panX: 100, panY: 50 })

    expect(getViewport).not.toHaveBeenCalled()
    expect(context.clearRect).toHaveBeenCalled()
  })

  it('keeps the previous frame while NVL has no viewport yet', () => {
    const { canvas, handle } = renderBackdrop(() => null)
    giveSize(canvas, 800, 600)
    context.clearRect.mockClear()

    handle()?.repaint()

    // NVL is still initializing: leave the last frame instead of flashing blank.
    // (A cleared graph paints from a resting viewport, see GraphCanvas.)
    expect(context.clearRect).not.toHaveBeenCalled()
  })

  it('waits for node positions before placing names', () => {
    let nodes = new Map<string, BackdropNodeSnapshot>()
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      getNodes: () => nodes,
    })
    giveSize(canvas, 800, 600)

    handle()?.settle()
    expect(context.fillText).not.toHaveBeenCalled()

    nodes = settledNodes
    handle()?.settle()
    expect(paintedNames()).toHaveLength(2)
  })

  it('routes its own repaint triggers through requestRepaint and fades names in', () => {
    const requestRepaint = vi.fn()
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    const { canvas, handle } = renderBackdrop(getViewport, { requestRepaint })

    expect(requestRepaint).toHaveBeenCalled()
    expect(getViewport).not.toHaveBeenCalled()

    giveSize(canvas, 800, 600)
    handle()?.settle()
    requestRepaint.mockClear()
    handle()?.repaint()

    // A just-placed name is still fading in, so the backdrop asks for another frame.
    expect(requestRepaint).toHaveBeenCalled()
  })

  it('reads theme colours once and again only after a theme switch', async () => {
    const getComputedStyle = vi.spyOn(window, 'getComputedStyle')
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))
    giveSize(canvas, 800, 600)
    handle()?.repaint()
    getComputedStyle.mockClear()

    handle()?.repaint()
    handle()?.repaint()
    expect(getComputedStyle).not.toHaveBeenCalled()

    canvas.parentElement?.setAttribute('class', 'ndl-theme-dark')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(getComputedStyle).toHaveBeenCalled()
    getComputedStyle.mockRestore()
  })

  it('skips painting while the container has no size', () => {
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    const { handle } = renderBackdrop(getViewport)
    getViewport.mockClear()

    handle()?.repaint()

    expect(getViewport).not.toHaveBeenCalled()
    expect(context.clearRect).not.toHaveBeenCalled()
  })
})
