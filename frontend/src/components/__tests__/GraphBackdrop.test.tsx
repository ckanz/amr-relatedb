// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackdropLandmark } from '../../graph/pathogenBackdrop'
import type { BackdropNodeSnapshot } from '../../graph/backdrop/pipeline'
import { assignClusters, type BackdropRelationship } from '../../graph/backdrop/namePlacement'
import {
  GraphBackdrop,
  type GraphBackdropHandle,
  type NvlViewportReader,
} from '../graph/GraphBackdrop'

vi.mock('../../graph/backdrop/namePlacement', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../graph/backdrop/namePlacement')>()
  return { ...actual, assignClusters: vi.fn(actual.assignClusters) }
})

const assignClustersSpy = vi.mocked(assignClusters)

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
  assignClustersSpy.mockClear()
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
    relationships = [] as BackdropRelationship[],
  }: {
    backdropLandmarks?: BackdropLandmark[]
    getNodes?: () => ReadonlyMap<string, BackdropNodeSnapshot>
    relationships?: BackdropRelationship[]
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
      relationships={relationships}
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
    // A wide canvas keeps the zoomed mural font unclamped, so the name stays centred
    // under the pathogen and the assertion isolates the viewport projection.
    giveSize(canvas, 2000, 600)

    handle()?.repaint({ zoom: 2, panX: 100, panY: 50 })

    expect(getViewport).not.toHaveBeenCalled()
    // The centered landmark projects to x = (0 - 100) * 2 + 1000 = 800.
    const [, x] = context.fillText.mock.calls[0] as [string, number, number]
    expect(x).toBeCloseTo(800)
  })

  it('keeps the previous frame while NVL has no viewport yet', () => {
    const { canvas, handle } = renderBackdrop(() => null)
    giveSize(canvas, 800, 600)
    context.fillText.mockClear()
    context.clearRect.mockClear()

    handle()?.repaint()

    // NVL is still initializing: leave the last frame instead of flashing blank.
    // (A cleared graph paints from a resting viewport, see GraphCanvas.)
    expect(context.clearRect).not.toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('routes its own repaint triggers through requestRepaint when given', () => {
    const requestRepaint = vi.fn()
    const getViewport = vi.fn(() => ({ zoom: 1, panX: 0, panY: 0 }))
    render(
      <GraphBackdrop
        landmarks={landmarks}
        getViewport={getViewport}
        getNodes={() => new Map()}
        relationships={[]}
        requestRepaint={requestRepaint}
      />,
    )

    expect(requestRepaint).toHaveBeenCalled()
    expect(getViewport).not.toHaveBeenCalled()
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

    handle()?.repaint()

    expect(getViewport).not.toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('paints exactly once per repaint and never schedules animation frames itself', () => {
    const requestFrame = vi.fn()
    vi.stubGlobal('requestAnimationFrame', requestFrame)

    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }))
    giveSize(canvas, 800, 600)
    context.clearRect.mockClear()

    handle()?.repaint()
    handle()?.repaint({ zoom: 2, panX: 10, panY: 5 })

    // Frame orchestration (coalescing and following animations) belongs to the repaint
    // scheduler in GraphCanvas; the backdrop itself only paints synchronously.
    expect(context.clearRect).toHaveBeenCalledTimes(2)
    expect(requestFrame).not.toHaveBeenCalled()

    vi.unstubAllGlobals()
  })

  it('computes the cluster assignment once per graph change, not per paint', () => {
    const relationships: BackdropRelationship[] = [{ source: 'p1', target: 'g1' }]
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: -380, y: 0, radius: 38 }],
      ['g1', { x: -380, y: 120, radius: 16 }],
    ])
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      backdropLandmarks: [landmarks[0]],
      getNodes: () => nodes,
      relationships,
    })
    giveSize(canvas, 800, 600)

    handle()?.repaint()
    handle()?.repaint()

    // Both paints saw the same graph identity (only positions can move per paint), so
    // the O(nodes + relationships) BFS ran exactly once.
    expect(assignClustersSpy).toHaveBeenCalledTimes(1)

    // Expanding the cluster (a new node joins the graph) recomputes it once.
    nodes.set('g2', { x: -380, y: -120, radius: 16 })
    relationships.push({ source: 'p1', target: 'g2' })
    handle()?.repaint()

    expect(assignClustersSpy).toHaveBeenCalledTimes(2)
  })

  it('keeps names from sliding under floating UI panels like the graph key', () => {
    let handle: GraphBackdropHandle | null = null
    const { container } = render(
      <section className="graph-canvas">
        <GraphBackdrop
          ref={(latest) => {
            handle = latest
          }}
          landmarks={[centeredLandmark]}
          getViewport={() => ({ zoom: 1, panX: 0, panY: 0 })}
          getNodes={() => centeredNodes}
          relationships={[]}
        />
        <aside className="graph-key" />
      </section>,
    )
    const canvas = container.querySelector<HTMLCanvasElement>('canvas.graph-backdrop')
    if (canvas === null) {
      throw new Error('The backdrop canvas was not rendered')
    }
    giveSize(canvas, 800, 600)
    // The panel covers the radial default spot below the centered pathogen.
    const panel = container.querySelector('.graph-key')
    if (panel === null) {
      throw new Error('The graph key panel was not rendered')
    }
    panel.getBoundingClientRect = () =>
      ({ left: 300, right: 500, top: 340, bottom: 440, width: 200, height: 100 }) as DOMRect

    handle?.repaint()

    const [, x, y] = context.fillText.mock.calls[0] as [string, number, number]
    const fontSize = Number(/ (\d+(?:\.\d+)?)px/.exec(context.font)?.[1])
    const width = 21 * fontSize * 0.55
    const halfHeight = (fontSize * 1.15) / 2 + 4
    const box = {
      left: x - width / 2 - 4,
      right: x + width / 2 + 4,
      top: y - halfHeight - 4,
      bottom: y + halfHeight + 4,
    }
    const overlapsPanel =
      box.left < 500 && box.right > 300 && box.top < 440 && box.bottom > 340
    expect(overlapsPanel).toBe(false)
  })

  it('places the name clear of a cluster member parked on the radial label spot', () => {
    // The gene sits directly below the pathogen — exactly where the radial fallback
    // would paint the name — so the cluster-aware placement must move it.
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', { x: 0, y: 0, radius: 38 }],
      ['g1', { x: 0, y: 89, radius: 16 }],
    ])
    const { canvas, handle } = renderBackdrop(() => ({ zoom: 1, panX: 0, panY: 0 }), {
      backdropLandmarks: [landmarks[0]],
      getNodes: () => nodes,
      relationships: [{ source: 'p1', target: 'g1' }],
    })
    giveSize(canvas, 800, 600)

    handle()?.repaint()

    const [name, x, y] = context.fillText.mock.calls[0] as [string, number, number]
    expect(name).toBe('Klebsiella pneumoniae')
    // The gene projects to screen (400, 389); the padded label box must not cover it.
    const width = 21 * 64 * 0.55
    const halfHeight = (64 * 1.15) / 2 + 4
    const insideBox =
      x - width / 2 - 4 < 400 && 400 < x + width / 2 + 4 && y - halfHeight - 4 < 389 && 389 < y + halfHeight + 4
    expect(insideBox).toBe(false)
  })
})
