// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackdropLandmark } from '../../graph/pathogenBackdrop'
import {
  BACKDROP_LABEL_GAP_PX,
  BACKDROP_NODE_WORLD_RADIUS,
  BACKDROP_WORLD_FONT_SIZE,
} from '../../graph/pathogenBackdrop'
import {
  GraphBackdrop,
  type GraphBackdropHandle,
  type NvlViewportReader,
} from '../graph/GraphBackdrop'

const landmarks: BackdropLandmark[] = [
  { id: 'p1', name: 'Klebsiella pneumoniae', x: -380, y: 0 },
  { id: 'p2', name: 'Escherichia coli', x: 380, y: 0 },
]

const fakeContext = () => ({
  clearRect: vi.fn(),
  setTransform: vi.fn(),
  fillText: vi.fn(),
  font: '',
  textAlign: '',
  textBaseline: '',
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
})

function renderBackdrop(getViewport: NvlViewportReader) {
  let handle: GraphBackdropHandle | null = null
  const { container } = render(
    <GraphBackdrop
      ref={(latest) => {
        handle = latest
      }}
      landmarks={landmarks}
      getViewport={getViewport}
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

  it('paints every landmark name once a viewport and container size exist', () => {
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))
    giveSize(canvas, 800, 600)

    handle()?.repaint()

    expect(context.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0)
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 800, 600)
    const painted = context.fillText.mock.calls.map(([text]) => text)
    expect(painted).toEqual(['Klebsiella pneumoniae', 'Escherichia coli'])
    expect(canvas.width).toBe(800)
    expect(canvas.height).toBe(600)
  })

  it('tracks pan and zoom through the viewport reader on each repaint', () => {
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 2, panX: 100, panY: 50 }))
    giveSize(canvas, 800, 600)

    handle()?.repaint()

    // The left pole at x = -380 lands at (-380 - 100) * 2 + 400 = -560 CSS pixels,
    // shifted further left by the outward label offset (gap + node radius + half the
    // 128 px font, all at 2x zoom).
    const offset =
      BACKDROP_LABEL_GAP_PX + BACKDROP_NODE_WORLD_RADIUS * 2 + (BACKDROP_WORLD_FONT_SIZE * 2) / 2
    const [, leftX] = context.fillText.mock.calls[0] as [string, number, number]
    expect(leftX).toBe((-380 - 100) * 2 + 400 - offset)
  })

  it('uses an explicit viewport snapshot before NVL commits the new pan and zoom', () => {
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    const { canvas, handle } = renderBackdrop(getViewport)
    giveSize(canvas, 800, 600)

    handle()?.repaint({ zoom: 2, panX: 100, panY: 50 })

    expect(getViewport).not.toHaveBeenCalled()
    const offset =
      BACKDROP_LABEL_GAP_PX + BACKDROP_NODE_WORLD_RADIUS * 2 + (BACKDROP_WORLD_FONT_SIZE * 2) / 2
    const [, leftX] = context.fillText.mock.calls[0] as [string, number, number]
    expect(leftX).toBeCloseTo((-380 - 100) * 2 + 400 - offset)
  })

  it('leaves the mural untouched while NVL has no viewport', () => {
    const { canvas, handle } = renderBackdrop(() => null)
    giveSize(canvas, 800, 600)
    context.fillText.mockClear()

    handle()?.repaint()

    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('skips painting while the container has no size', () => {
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    const { handle } = renderBackdrop(getViewport)

    handle()?.repaint()

    expect(getViewport).not.toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })
})
