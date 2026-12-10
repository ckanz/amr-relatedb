import { describe, expect, it } from 'vitest'
import { computePathogenPinMap } from '../../pathogenAnchors'
import {
  BACKDROP_FADED_LABEL_ALPHA,
  BACKDROP_FIT_SHRINK,
  BACKDROP_LABEL_GAP_PX,
  BACKDROP_LABEL_PADDING_PX,
  BACKDROP_NODE_FADE_MARGIN_PX,
  backdropLabelsOverlap,
  fitBackdropLabels,
  placeBackdropLabels,
  type PlacedLabel,
} from '../namePlacement'
import {
  BACKDROP_DEFAULT_NODE_WORLD_RADIUS,
  type BackdropNodeSnapshot,
} from '../pipeline'
import {
  BACKDROP_LABEL_HEIGHT_RATIO,
  type BackdropLandmark,
  type BackdropViewport,
} from '../../pathogenBackdrop'
import { toNvlNode } from '../../nvlStyling'

const viewport = (overrides: Partial<BackdropViewport> = {}): BackdropViewport => ({
  zoom: 1,
  panX: 0,
  panY: 0,
  width: 800,
  height: 600,
  devicePixelRatio: 1,
  ...overrides,
})

const nodeSnapshot = (x: number, y: number, radius = 16): BackdropNodeSnapshot => ({
  x,
  y,
  radius,
})

/** Reproduces the painter's label box so tests can assert node clearance. */
function labelBox(label: PlacedLabel) {
  const halfWidth = label.width / 2 + BACKDROP_LABEL_PADDING_PX / 2
  const halfHeight = label.height / 2 + BACKDROP_LABEL_PADDING_PX / 2

  return {
    left: label.centerX - halfWidth,
    right: label.centerX + halfWidth,
    top: label.centerY - halfHeight,
    bottom: label.centerY + halfHeight,
  }
}

function nodeBox(x: number, y: number, radius: number) {
  const reach = radius + BACKDROP_NODE_FADE_MARGIN_PX

  return { left: x - reach, right: x + reach, top: y - reach, bottom: y + reach }
}

function overlaps(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

const singleLandmark = (x = 0, y = 0): BackdropLandmark => ({
  id: 'p1',
  name: 'Klebsiella pneumoniae',
  x,
  y,
})

const longNames = [
  'Citrobacter freundii',
  'Enterococcus faecium',
  'Escherichia coli',
  'Klebsiella pneumoniae',
  'Pseudomonas aeruginosa',
  'Salmonella enterica',
  'Staphylococcus aureus',
  'Streptococcus pneumoniae',
]

/** Comparison-style landmarks on a ring around the origin, with matching node snapshots. */
function ringComparison(radius = 480) {
  const landmarks: BackdropLandmark[] = longNames.map((name, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / longNames.length
    return { id: `p${index}`, name, x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
  })
  const nodes = new Map<string, BackdropNodeSnapshot>(
    landmarks.map((landmark) => [
      landmark.id,
      nodeSnapshot(landmark.x, landmark.y, BACKDROP_DEFAULT_NODE_WORLD_RADIUS),
    ]),
  )

  return { landmarks, nodes }
}

describe('placeBackdropLabels', () => {
  it('places a lone centered pathogen name below its node', () => {
    const [label] = placeBackdropLabels({
      landmarks: [singleLandmark()],
      viewport: viewport(),
      nodes: new Map([['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)]]),
      fontSize: 40,
    })

    expect(label.centerX).toBeCloseTo(400)
    expect(label.centerY).toBeGreaterThan(300)
    expect(label.alpha).toBe(1)
  })

  it('places the name away from the cluster instead of over its neighbours', () => {
    // The pathogen sits at the origin with its whole cluster to the right, so the
    // label must end up on the left.
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)],
      ['g1', nodeSnapshot(160, -40)],
      ['g2', nodeSnapshot(180, 40)],
      ['g3', nodeSnapshot(200, 0)],
    ])

    const [label] = placeBackdropLabels({
      landmarks: [singleLandmark()],
      viewport: viewport(),
      nodes,
      fontSize: 40,
    })

    expect(label.centerX).toBeLessThan(400)
    expect(label.alpha).toBe(1)
    // The label box must not cover any cluster node.
    for (const [id, node] of nodes) {
      if (id === 'p1') continue
      const screenX = node.x + 400
      const screenY = node.y + 300
      expect(overlaps(labelBox(label), nodeBox(screenX, screenY, node.radius))).toBe(false)
    }
  })

  it('uses live node positions over the pinned landmark coordinates', () => {
    const placeWith = (liveX: number) =>
      placeBackdropLabels({
        landmarks: [singleLandmark(0, 0)],
        viewport: viewport({ width: 2000, height: 1200 }),
        nodes: new Map([['p1', nodeSnapshot(liveX, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)]]),
        fontSize: 40,
      })[0]

    const atOrigin = placeWith(0)
    const atLive = placeWith(300)

    // The label follows the live node, so moving the live node 300 units right moves
    // the label right too, instead of staying at the stale pinned landmark.
    expect(atLive.centerX - atOrigin.centerX).toBeCloseTo(300)
  })

  it('never covers a node obstacle when a clear direction exists', () => {
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)],
      // A node right where the fallback (below) label would go.
      ['g1', nodeSnapshot(0, 90)],
    ])

    const [label] = placeBackdropLabels({
      landmarks: [singleLandmark()],
      viewport: viewport(),
      nodes,
      fontSize: 40,
    })

    expect(overlaps(labelBox(label), nodeBox(400, 390, 16))).toBe(false)
    expect(label.alpha).toBe(1)
  })

  it('keeps two labels apart for a two-pathogen comparison', () => {
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', nodeSnapshot(-380, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)],
      ['p2', nodeSnapshot(380, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)],
    ])
    const landmarks: BackdropLandmark[] = [
      { id: 'p1', name: 'Escherichia coli', x: -380, y: 0 },
      { id: 'p2', name: 'Klebsiella pneumoniae', x: 380, y: 0 },
    ]

    const labels = placeBackdropLabels({
      landmarks,
      viewport: viewport(),
      nodes,
      fontSize: 40,
    })

    expect(labels).toHaveLength(2)
    expect(overlaps(labelBox(labels[0]), labelBox(labels[1]))).toBe(false)
  })

  it('keeps every name clear of the others for a large comparison', () => {
    const { landmarks, nodes } = ringComparison()

    const labels = placeBackdropLabels({
      landmarks,
      viewport: viewport({ width: 1200, height: 900 }),
      nodes,
      fontSize: 32,
    })

    expect(labels).toHaveLength(longNames.length)
    expect(backdropLabelsOverlap(labels)).toBe(false)
  })

  it('fades a label when every direction is blocked by nodes', () => {
    const nodes = new Map<string, BackdropNodeSnapshot>([
      ['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)],
      // A dense cluster big enough to cover every candidate label position.
      ['blocker', nodeSnapshot(0, 0, 600)],
    ])

    const [label] = placeBackdropLabels({
      landmarks: [singleLandmark()],
      viewport: viewport(),
      nodes,
      fontSize: 40,
    })

    expect(label.alpha).toBe(BACKDROP_FADED_LABEL_ALPHA)
  })

  it('keeps the label box inside the viewport when the node hugs an edge', () => {
    const [label] = placeBackdropLabels({
      landmarks: [{ id: 'p1', name: 'E. coli', x: 390, y: 0 }],
      viewport: viewport(),
      nodes: new Map([['p1', nodeSnapshot(390, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)]]),
      fontSize: 40,
    })

    // The node projects to x = 790; the label must be pushed inward, not off the edge.
    expect(label.centerX).toBeLessThan(790)
  })

  it('scales the label offset with the zoom-scaled font size', () => {
    const place = (zoom: number) =>
      placeBackdropLabels({
        landmarks: [singleLandmark()],
        viewport: viewport({ zoom }),
        nodes: new Map([['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)]]),
        fontSize: 40 * zoom,
      })[0]

    const base = place(1)
    const zoomed = place(2)
    const baseOffset = Math.hypot(base.centerX - 400, base.centerY - 300)
    const zoomedOffset = Math.hypot(zoomed.centerX - 400, zoomed.centerY - 300)
    expect(zoomedOffset).toBeGreaterThan(baseOffset * 1.5)
  })

  it('is deterministic for identical inputs', () => {
    const { landmarks, nodes } = ringComparison()

    const first = placeBackdropLabels({ landmarks, viewport: viewport(), nodes, fontSize: 40 })
    const second = placeBackdropLabels({ landmarks, viewport: viewport(), nodes, fontSize: 40 })

    expect(second).toEqual(first)
  })

  it('measures label widths with the supplied measurer', () => {
    const [label] = placeBackdropLabels({
      landmarks: [singleLandmark()],
      viewport: viewport(),
      nodes: new Map([['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)]]),
      fontSize: 40,
      measureWidth: () => 123,
    })

    expect(label.width).toBe(123)
    expect(label.height).toBeCloseTo(40 * BACKDROP_LABEL_HEIGHT_RATIO)
  })

  it('never places a label on top of its own node', () => {
    const [label] = placeBackdropLabels({
      landmarks: [singleLandmark()],
      viewport: viewport(),
      nodes: new Map([['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)]]),
      fontSize: 40,
    })

    const distance = Math.hypot(label.centerX - 400, label.centerY - 300)
    expect(distance).toBeGreaterThanOrEqual(
      BACKDROP_DEFAULT_NODE_WORLD_RADIUS + BACKDROP_LABEL_GAP_PX,
    )
  })

  it('matches the NVL radius of a pinned priority pathogen', () => {
    const pathogen = toNvlNode({
      id: 'p1',
      label: 'Pathogen',
      properties: { isPriority: true },
    })

    expect(pathogen.size).toBe(BACKDROP_DEFAULT_NODE_WORLD_RADIUS)
  })

  it('mirrors computePathogenPinMap landmarks for a real graph', () => {
    const graphNodes = [
      { id: 'p1', label: 'Pathogen' as const, properties: { name: 'Alpha' } },
      { id: 'p2', label: 'Pathogen' as const, properties: { name: 'Beta' } },
    ]
    const pinMap = computePathogenPinMap(graphNodes, true)

    expect([...pinMap.keys()]).toEqual(['p1', 'p2'])
  })
})

describe('fitBackdropLabels', () => {
  it('shrinks the font until a crowded comparison has no overlapping labels', () => {
    const { landmarks, nodes } = ringComparison()

    const { fontSize, labels } = fitBackdropLabels(
      { landmarks, viewport: viewport({ width: 800, height: 600 }), nodes, fontSize: 64 },
      12,
    )

    expect(labels).toHaveLength(longNames.length)
    expect(backdropLabelsOverlap(labels)).toBe(false)
    expect(fontSize).toBeLessThan(64)
    expect(fontSize).toBeGreaterThanOrEqual(12)
  })

  it('keeps the requested size when nothing collides', () => {
    const { fontSize, labels } = fitBackdropLabels(
      {
        landmarks: [singleLandmark()],
        viewport: viewport(),
        nodes: new Map([['p1', nodeSnapshot(0, 0, BACKDROP_DEFAULT_NODE_WORLD_RADIUS)]]),
        fontSize: 40,
      },
      12,
    )

    expect(fontSize).toBe(40)
    expect(labels).toHaveLength(1)
  })

  it('stops at the minimum font size for pathological layouts', () => {
    // Ten identical labels on top of each other can never be separated by shrinking.
    const landmarks: BackdropLandmark[] = Array.from({ length: 10 }, (_, index) => ({
      id: `p${index}`,
      name: 'Klebsiella pneumoniae',
      x: 0,
      y: 0,
    }))
    const nodes = new Map<string, BackdropNodeSnapshot>(
      landmarks.map((landmark) => [landmark.id, nodeSnapshot(0, 0, 38)]),
    )

    const { fontSize } = fitBackdropLabels(
      { landmarks, viewport: viewport(), nodes, fontSize: 40 },
      12,
    )

    // 40 * 0.82^12 clamps at 12; the fitting pass returns the smallest readable font.
    expect(fontSize).toBeLessThanOrEqual(40 * BACKDROP_FIT_SHRINK)
    expect(fontSize).toBeGreaterThanOrEqual(12)
  })
})
