import { describe, expect, it } from 'vitest'
import { computePathogenPinMap } from '../../pathogenAnchors'
import {
  assignClusters,
  BACKDROP_LABEL_GAP_PX,
  BACKDROP_LABEL_PADDING_PX,
  BACKDROP_FADED_LABEL_ALPHA,
  BACKDROP_FIT_SHRINK,
  BACKDROP_NODE_FADE_MARGIN_PX,
  backdropLabelsOverlap,
  clusterExtent,
  extentAt,
  fitBackdropLabels,
  placeBackdropLabels,
  placeNames,
  type BackdropRelationship,
  type ClusterExtent,
  type ClusterNodePosition,
  type PlacedLabel,
  type PlacedName,
} from '../namePlacement'
import {
  BACKDROP_DEFAULT_NODE_WORLD_RADIUS,
  type BackdropNodeSnapshot,
} from '../pipeline'
import {
  BACKDROP_LABEL_HEIGHT_RATIO,
  BACKDROP_MIN_FONT_PX,
  estimateLabelWidth,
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

// ---------------------------------------------------------------------------
// Pure cluster-aware placement (graph based)
// ---------------------------------------------------------------------------

/** Stable injected measurer: 8 CSS pixels per character, no canvas needed. */
const measureByLength = (name: string): number => name.length * 8

/** Reconstructs the painter-side label box (with padding) for a placed name. */
function placedNameBox(label: PlacedName, width: number) {
  const halfWidth = width / 2 + BACKDROP_LABEL_PADDING_PX / 2
  const halfHeight = (label.fontSize * BACKDROP_LABEL_HEIGHT_RATIO) / 2 + BACKDROP_LABEL_PADDING_PX / 2

  return {
    left: label.x - halfWidth,
    right: label.x + halfWidth,
    top: label.y - halfHeight,
    bottom: label.y + halfHeight,
  }
}

/** Circle (node) versus padded label box intersection, mirroring the placement checks. */
function circleOverlapsBox(cx: number, cy: number, r: number, box: {
  left: number
  right: number
  top: number
  bottom: number
}): boolean {
  const nearestX = Math.max(box.left, Math.min(cx, box.right))
  const nearestY = Math.max(box.top, Math.min(cy, box.bottom))

  return Math.hypot(nearestX - cx, nearestY - cy) < r
}

interface RingScenario {
  landmarks: BackdropLandmark[]
  positions: Map<string, ClusterNodePosition>
  relationships: BackdropRelationship[]
}

/**
 * Synthetic comparison: pathogens pinned on a 1000-unit ring, each with a few genes
 * pulled toward the ring centre (as a force layout would), so the outward side of
 * every pathogen stays open.
 */
function ringScenario(pathogenCount: number, ringRadius = 1000): RingScenario {
  const landmarks: BackdropLandmark[] = []
  const positions = new Map<string, ClusterNodePosition>()
  const relationships: BackdropRelationship[] = []
  const genesPerPathogen = 4

  for (let index = 0; index < pathogenCount; index += 1) {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / pathogenCount
    const id = `p${index}`
    const x = ringRadius * Math.cos(angle)
    const y = ringRadius * Math.sin(angle)
    landmarks.push({ id, name: longNames[index % longNames.length], x, y })
    positions.set(id, { x, y, radius: 38 })

    const inward = angle + Math.PI
    for (let gene = 0; gene < genesPerPathogen; gene += 1) {
      const spread = (gene - (genesPerPathogen - 1) / 2) * 90
      const depth = 140 + (gene % 2) * 50
      const geneId = `g${index}-${gene}`
      positions.set(geneId, {
        x: x + Math.cos(inward) * depth - Math.sin(inward) * spread,
        y: y + Math.sin(inward) * depth + Math.cos(inward) * spread,
        radius: 16,
      })
      relationships.push({ source: id, target: geneId })
    }
  }

  return { landmarks, positions, relationships }
}

/** Runs the full pure pipeline for a scenario: assign clusters, build extents, place. */
function placeScenario(scenario: RingScenario, size = { width: 3200, height: 2600 }): PlacedName[] {
  const assignment = assignClusters(scenario.landmarks, scenario.positions, scenario.relationships)
  const memberLists = new Map<string, ClusterNodePosition[]>(
    scenario.landmarks.map((landmark) => [landmark.id, []]),
  )
  for (const [nodeId, landmarkId] of assignment) {
    const position = scenario.positions.get(nodeId)
    const members = memberLists.get(landmarkId)
    if (position !== undefined && members !== undefined) {
      members.push(position)
    }
  }
  const extents = new Map<string, ClusterExtent>()
  for (const landmark of scenario.landmarks) {
    extents.set(landmark.id, clusterExtent(landmark, memberLists.get(landmark.id) ?? []))
  }

  return placeNames(scenario.landmarks, extents, viewport(size), measureByLength)
}

describe('assignClusters', () => {
  it('assigns genes to the closest pathogen by hops, breaking ties by distance', () => {
    const landmarks: BackdropLandmark[] = [
      { id: 'p1', name: 'A', x: -100, y: 0 },
      { id: 'p2', name: 'B', x: 100, y: 0 },
    ]
    const positions = new Map<string, ClusterNodePosition>([
      ['p1', { x: -100, y: 0, radius: 38 }],
      ['p2', { x: 100, y: 0, radius: 38 }],
      // A gene shared by both pathogens: one hop from each, much nearer p1.
      ['shared', { x: -80, y: 0, radius: 16 }],
      // Reachable in one hop from p2 but two hops from p1 (via the bridge gene).
      ['farGene', { x: 0, y: 0, radius: 16 }],
      ['bridge', { x: -90, y: 10, radius: 16 }],
    ])
    const relationships: BackdropRelationship[] = [
      { source: 'p1', target: 'shared' },
      { source: 'p2', target: 'shared' },
      { source: 'p1', target: 'bridge' },
      { source: 'bridge', target: 'farGene' },
      { source: 'p2', target: 'farGene' },
    ]

    const assignment = assignClusters(landmarks, positions, relationships)

    expect(assignment.get('shared')).toBe('p1')
    // Fewest hops wins over geometric proximity.
    expect(assignment.get('farGene')).toBe('p2')
    expect(assignment.get('bridge')).toBe('p1')
    // Pathogens are landmarks, never members.
    expect(assignment.has('p1')).toBe(false)
    expect(assignment.has('p2')).toBe(false)
  })

  it('ignores unreachable nodes and never walks through another pathogen', () => {
    const landmarks: BackdropLandmark[] = [
      { id: 'p1', name: 'A', x: -100, y: 0 },
      { id: 'p2', name: 'B', x: 100, y: 0 },
    ]
    const positions = new Map<string, ClusterNodePosition>([
      ['p1', { x: -100, y: 0, radius: 38 }],
      ['p2', { x: 100, y: 0, radius: 38 }],
      ['island', { x: 500, y: 500, radius: 16 }],
      ['hiddenGene', { x: 110, y: 10, radius: 16 }],
    ])
    const relationships: BackdropRelationship[] = [
      // p1 and p2 touch directly, but p1 must not reach hiddenGene through p2.
      { source: 'p1', target: 'p2' },
      { source: 'p2', target: 'hiddenGene' },
    ]

    const assignment = assignClusters(landmarks, positions, relationships)

    expect(assignment.has('island')).toBe(false)
    expect(assignment.get('hiddenGene')).toBe('p2')
  })
})

describe('clusterExtent', () => {
  it('measures member reach per direction and floors the extent at the node radius', () => {
    const landmark = { x: 10, y: 20 }
    const extent = clusterExtent(landmark, [
      { x: 110, y: 20, radius: 16 }, // due east: reach 100 + 16
      { x: 10, y: -80, radius: 0 }, // due north: reach 100
    ])

    expect(extent.centerX).toBe(10)
    expect(extent.centerY).toBe(20)
    expect(extent.radius).toBe(116)
    expect(extentAt(extent, 0)).toBe(116)
    expect(extentAt(extent, -Math.PI / 2)).toBe(100)
    // Empty directions still clear the landmark's own node.
    expect(extentAt(extent, Math.PI / 2)).toBe(38)
  })
})

describe('placeNames', () => {
  it('places a fully surrounded pathogen name into the open gap', () => {
    const landmark: BackdropLandmark = { id: 'p1', name: 'Klebsiella pneumoniae', x: 0, y: 0 }
    const positions = new Map<string, ClusterNodePosition>([['p1', { x: 0, y: 0, radius: 38 }]])
    const relationships: BackdropRelationship[] = []
    // Genes all around at radius 240 except an angular gap opening to the right (±60°).
    for (let degrees = -180; degrees < 180; degrees += 15) {
      if (Math.abs(degrees) <= 60) {
        continue
      }
      const radians = (degrees * Math.PI) / 180
      positions.set(`g${degrees}`, {
        x: 240 * Math.cos(radians),
        y: 240 * Math.sin(radians),
        radius: 16,
      })
      relationships.push({ source: 'p1', target: `g${degrees}` })
    }

    const members = [...positions.entries()]
      .filter(([id]) => id !== 'p1')
      .map(([, position]) => position)
    const extents = new Map([['p1', clusterExtent(landmark, members)]])
    const [placed] = placeNames(
      [landmark],
      extents,
      viewport({ width: 1600, height: 1200 }),
      measureByLength,
    )

    // The viewport centre projects world (0, 0) to (800, 600): the label must sit in
    // the gap (right of the pathogen). The nearest genes flank the gap at ±75°.
    expect(placed.x).toBeGreaterThan(800 + 38)
    const direction = Math.atan2(placed.y - 600, placed.x - 800)
    expect(Math.abs(direction)).toBeLessThan((75 * Math.PI) / 180)
  })

  it.each([1, 2, 6, 12])(
    'keeps %i labels clear of every node circle and every other label',
    (pathogenCount) => {
      const scenario = ringScenario(pathogenCount)

      const placed = placeScenario(scenario)

      expect(placed).toHaveLength(pathogenCount)
      const centreX = 3200 / 2
      const centreY = 2600 / 2
      const boxes = placed.map((label) => {
        const landmark = scenario.landmarks.find((entry) => entry.id === label.id)
        return placedNameBox(label, measureByLength(landmark === undefined ? label.id : landmark.name))
      })
      for (let i = 0; i < placed.length; i += 1) {
        for (let j = i + 1; j < placed.length; j += 1) {
          expect(overlaps(boxes[i], boxes[j])).toBe(false)
        }
        for (const [nodeId, position] of scenario.positions) {
          const nodeScreenX = position.x + centreX
          const nodeScreenY = position.y + centreY
          const radius = position.radius ?? 38
          expect(
            circleOverlapsBox(nodeScreenX, nodeScreenY, radius, boxes[i]),
            `label ${placed[i].id} overlaps node ${nodeId}`,
          ).toBe(false)
        }
      }
    },
  )

  it('prefers an on-screen direction when the preferred one would leave the viewport', () => {
    // A lone pathogen near the bottom edge: the radial default (below) would push the
    // name off the canvas, so the placement must pick a direction that fits.
    const landmark = singleLandmark(0, 250)
    const extents = new Map([['p1', clusterExtent(landmark, [])]])

    const [placed] = placeNames([landmark], extents, viewport(), measureByLength)

    const box = placedNameBox(placed, measureByLength(landmark.name))
    expect(box.bottom).toBeLessThanOrEqual(600)
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(800)
  })

  it('keeps names clear of floating UI panels passed as obstacles', () => {
    // A panel covers the radial default spot below the pathogen, so the name must be
    // placed somewhere that does not slide underneath it.
    const landmark = singleLandmark()
    const extents = new Map([['p1', clusterExtent(landmark, [])]])
    const panel = { left: 300, right: 500, top: 340, bottom: 440 }

    const [placed] = placeNames([landmark], extents, viewport(), measureByLength, [panel])

    const box = placedNameBox(placed, measureByLength(landmark.name))
    expect(overlaps(box, panel)).toBe(false)
  })

  it('shrinks the shared font so the widest name fits the viewport width', () => {
    // A deep zoom on a narrow canvas: the zoom-scaled font would clip the name, so
    // the placement must shrink it until the whole name fits.
    const landmark = singleLandmark()
    const extents = new Map([['p1', clusterExtent(landmark, [])]])
    const narrow = viewport({ zoom: 4, width: 320, height: 600 })

    const [placed] = placeNames([landmark], extents, narrow, estimateLabelWidth)

    const width = estimateLabelWidth(landmark.name, placed.fontSize)
    expect(width).toBeLessThanOrEqual(320)
    expect(placed.fontSize).toBeLessThan(64 * 4)
    expect(placed.fontSize).toBeGreaterThanOrEqual(BACKDROP_MIN_FONT_PX)
  })

  it('keeps each label centre closer to its own landmark than to any other', () => {
    const scenario = ringScenario(6)

    const placed = placeScenario(scenario)

    expect(placed).toHaveLength(6)
    const centreX = 3200 / 2
    const centreY = 2600 / 2
    const landmarkPixels = scenario.landmarks.map((landmark) => ({
      x: landmark.x + centreX,
      y: landmark.y + centreY,
    }))
    for (let index = 0; index < placed.length; index += 1) {
      const own = Math.hypot(
        placed[index].x - landmarkPixels[index].x,
        placed[index].y - landmarkPixels[index].y,
      )
      for (let other = 0; other < landmarkPixels.length; other += 1) {
        if (other === index) {
          continue
        }
        const foreign = Math.hypot(
          placed[index].x - landmarkPixels[other].x,
          placed[index].y - landmarkPixels[other].y,
        )
        expect(own).toBeLessThan(foreign)
      }
    }
  })

  it('is deterministic for identical input', () => {
    const scenario = ringScenario(12)

    const first = placeScenario(scenario)
    const second = placeScenario(scenario)

    expect(second).toEqual(first)
  })

  it('places names for 2000 nodes and 20 landmarks in under 10 ms', () => {
    const scenario = ringScenario(20, 1200)
    // Fill out to 2000 nodes: the remaining genes attach in small blobs around their
    // pathogen and chain to the previous gene, all deterministic.
    for (let index = 0; scenario.positions.size < 2000; index += 1) {
      const landmark = scenario.landmarks[index % scenario.landmarks.length]
      const angle = index * 2.399963229728653 // golden angle, deterministic spread
      const distance = 120 + (index % 7) * 45
      const geneId = `bulk${index}`
      scenario.positions.set(geneId, {
        x: landmark.x + Math.cos(angle) * distance,
        y: landmark.y + Math.sin(angle) * distance,
        radius: 16,
      })
      scenario.relationships.push({ source: landmark.id, target: geneId })
      if (index % 7 !== 0) {
        scenario.relationships.push({ source: `bulk${index - 1}`, target: geneId })
      }
    }

    const run = (): void => {
      placeScenario(scenario, { width: 4000, height: 3200 })
    }

    // Warm up so JIT compilation does not pollute the timing, then take the best of
    // several runs: a single run in a fresh worker is dominated by JIT and GC noise.
    for (let warmup = 0; warmup < 5; warmup += 1) {
      run()
    }
    let elapsed = Infinity
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const start = performance.now()
      run()
      elapsed = Math.min(elapsed, performance.now() - start)
    }

    expect(elapsed).toBeLessThan(10)
  })
})
