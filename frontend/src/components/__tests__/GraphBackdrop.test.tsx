// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackdropLandmark } from '../../graph/pathogenBackdrop'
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

const fakeContext = () => ({
  clearRect: vi.fn(),
  setTransform: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  strokeText: vi.fn(),
  fillText: vi.fn(),
  font: '',
  textAlign: '',
  textBaseline: '',
  lineJoin: '',
  lineWidth: 0,
  strokeStyle: '',
  fillStyle: '',
  globalAlpha: 1,
})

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

function renderBackdrop(getViewport: NvlViewportReader, overrides: Partial<Props> = {}) {
  let handle: GraphBackdropHandle | null = null
  const props: Props = {
    landmarks,
    getViewport,
    getNodes: () => settledNodes,
    relationships: [] as BackdropRelationship[],
    placementKey: 'map-1',
    ...overrides,
  }
  const element = (next: Props) => (
    <GraphBackdrop
      ref={(latest) => {
        handle = latest
      }}
      {...next}
    />
  )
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

const paintedNames = () => context.fillText.mock.calls.map(([text]) => text as string)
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
