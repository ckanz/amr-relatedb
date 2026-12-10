// @vitest-environment jsdom
import '../../test/setupDom'

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackdropLandmark } from '../../graph/pathogenBackdrop'
import type { BackdropNodeSnapshot } from '../../graph/backdrop/pipeline'
import {
  BACKDROP_FOLLOW_MS,
  GraphBackdrop,
  type GraphBackdropHandle,
  type NvlViewportReader,
} from '../graph/GraphBackdrop'

const landmarks: BackdropLandmark[] = [
  { id: 'p1', name: 'Klebsiella pneumoniae', x: -380, y: 0 },
  { id: 'p2', name: 'Escherichia coli', x: 380, y: 0 },
]

const centeredLandmark: BackdropLandmark = {
  id: 'p1',
  name: 'Klebsiella pneumoniae',
  x: 0,
  y: 0,
}

const centeredNodes = new Map<string, BackdropNodeSnapshot>([
  ['p1', { x: 0, y: 0, radius: 38 }],
])

const fakeContext = () => ({
  clearRect: vi.fn(),
  setTransform: vi.fn(),
  beginPath: vi.fn(),
  arc: vi.fn(),
  moveTo: vi.fn(),
  fill: vi.fn(),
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
  HTMLCanvasElement.prototype.getContext = ((
    contextId: unknown,
  ) =>
    contextId === '2d' ? (context as unknown as CanvasRenderingContext2D) : null) as typeof originalGetContext
})

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext
  cleanup()
  vi.useRealTimers()
})

function renderBackdrop(
  getViewport: NvlViewportReader,
  {
    backdropLandmarks = landmarks,
    getNodes = () => new Map(),
  }: {
    backdropLandmarks?: BackdropLandmark[]
    getNodes?: () => ReadonlyMap<string, BackdropNodeSnapshot>
  } = {},
) {
  let handle: GraphBackdropHandle | null = null
  const { container } = render(
    <GraphBackdrop
      ref={(latest) => {
        handle = latest
      }}
      landmarks={backdropLandmarks}
      getViewport={getViewport}
      getNodes={getNodes}
    />,
  )
  const canvas = container.querySelector<HTMLCanvasElement>('canvas.graph-backdrop')
  if (canvas === null) {
    throw new Error('The backdrop canvas was not rendered')
  }

  return { canvas, handle: () => handle }
}

function giveSize(canvas: HTMLCanvasElement, width: number, height: number): void {
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => height })
}

describe('GraphBackdrop', () => {
  it('renders a hidden backdrop canvas that never intercepts pointers', () => {
    const { canvas } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))

    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(canvas.className).toBe('graph-backdrop')
  })

  it('paints the dot grid and every landmark name once a viewport and size exist', () => {
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))
    giveSize(canvas, 800, 600)

    handle()?.repaint()

    expect(context.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0)
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(context.arc).toHaveBeenCalled()
    const painted = context.fillText.mock.calls.map(([text]) => text)
    expect(painted).toEqual(['Klebsiella pneumoniae', 'Escherichia coli'])
    expect(canvas.width).toBe(800)
    expect(canvas.height).toBe(600)
  })

  it('keeps the world-space dot grid painted even without pinned pathogens', () => {
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      backdropLandmarks: [],
      getNodes: () => new Map(),
    })
    giveSize(canvas, 800, 600)

    handle()?.repaint()

    expect(context.arc).toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('tracks pan and zoom through the viewport reader on each repaint', () => {
    let zoom = 1
    const { canvas, handle } = renderBackdrop(() => ({ zoom, panX: 0, panY: 0 }), {
      backdropLandmarks: [centeredLandmark],
      getNodes: () => centeredNodes,
    })
    giveSize(canvas, 800, 600)

    handle()?.repaint()
    const [, firstX, firstY] = context.fillText.mock.calls[0] as [string, number, number]
    context.fillText.mockClear()
    zoom = 2
    handle()?.repaint()
    const [, zoomedX, zoomedY] = context.fillText.mock.calls[0] as [string, number, number]

    // A centered pathogen's name is placed below the node, so x stays centered while
    // the label offset from the center grows with the zoom.
    expect(firstX).toBeCloseTo(400)
    expect(zoomedX).toBeCloseTo(400)
    expect(zoomedY - 300).toBeGreaterThan(firstY - 300)
  })

  it('uses an explicit viewport snapshot before NVL commits the new pan and zoom', () => {
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    const { canvas, handle } = renderBackdrop(getViewport, {
      backdropLandmarks: [centeredLandmark],
      getNodes: () => centeredNodes,
    })
    giveSize(canvas, 800, 600)

    handle()?.repaint({ zoom: 2, panX: 100, panY: 50 })

    expect(getViewport).not.toHaveBeenCalled()
    // The centered landmark projects to x = (0 - 100) * 2 + 400 = 200.
    const [, x] = context.fillText.mock.calls[0] as [string, number, number]
    expect(x).toBeCloseTo(200)
  })

  it('clears the backdrop and paints nothing while NVL has no viewport', () => {
    const { canvas, handle } = renderBackdrop(() => null)
    giveSize(canvas, 800, 600)
    context.fillText.mockClear()
    context.clearRect.mockClear()

    handle()?.repaint()

    // A cleared graph must not leave a stale dot grid or names behind.
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('skips painting while the container has no size', () => {
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    const { handle } = renderBackdrop(getViewport)

    handle()?.repaint()

    expect(getViewport).not.toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('follows viewport animations frame by frame and stops when the scene settles', () => {
    vi.useFakeTimers()
    let viewport = { zoom: 1, panX: 0, panY: 0 }
    const { canvas, handle } = renderBackdrop(() => viewport)
    giveSize(canvas, 800, 600)

    act(() => handle()?.repaint())
    const initialPaints = context.clearRect.mock.calls.length

    // Animated fits change the viewport every frame: the follow loop repaints each one.
    viewport = { zoom: 2, panX: 40, panY: 20 }
    act(() => vi.advanceTimersByTime(64))
    expect(context.clearRect.mock.calls.length).toBeGreaterThan(initialPaints)

    // Once the viewport settles, the loop stops after the keep-alive window.
    act(() => vi.advanceTimersByTime(BACKDROP_FOLLOW_MS + 64))
    const settledPaints = context.clearRect.mock.calls.length
    act(() => vi.advanceTimersByTime(1000))
    expect(context.clearRect.mock.calls.length).toBe(settledPaints)
  })

  it('follows moving node positions during layout and stops when they settle', () => {
    vi.useFakeTimers()
    let nodeX = 0
    const getNodes = () =>
      new Map<string, BackdropNodeSnapshot>([
        ['p1', { x: nodeX, y: 0, radius: 38 }],
        ['g1', { x: nodeX + 100, y: 50, radius: 16 }],
      ])
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      getNodes,
    })
    giveSize(canvas, 800, 600)

    act(() => handle()?.repaint())
    const initialPaints = context.clearRect.mock.calls.length

    nodeX = 50
    act(() => vi.advanceTimersByTime(64))
    expect(context.clearRect.mock.calls.length).toBeGreaterThan(initialPaints)

    act(() => vi.advanceTimersByTime(BACKDROP_FOLLOW_MS + 64))
    const settledPaints = context.clearRect.mock.calls.length
    act(() => vi.advanceTimersByTime(1000))
    expect(context.clearRect.mock.calls.length).toBe(settledPaints)
  })
})
