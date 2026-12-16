import { describe, expect, it } from 'vitest'
import {
  assignClusters,
  BACKDROP_LABEL_PADDING,
  clusterExtent,
  extentAt,
  placeNames,
  type BackdropRelationship,
  type ClusterExtent,
  type ClusterNodePosition,
  type PlacedName,
} from '../namePlacement'
import { BACKDROP_LABEL_HEIGHT_RATIO, type BackdropLandmark } from '../../pathogenBackdrop'

function overlaps(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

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

// ---------------------------------------------------------------------------
// Pure cluster-aware placement (graph based)
// ---------------------------------------------------------------------------

/** Stable injected measurer: 8 world units per character, no canvas needed. */
const measureByLength = (name: string): number => name.length * 8

/** Reconstructs the painter-side label box (with padding) for a placed name. */
function placedNameBox(label: PlacedName, width: number) {
  const halfWidth = width / 2 + BACKDROP_LABEL_PADDING / 2
  const halfHeight = (label.fontSize * BACKDROP_LABEL_HEIGHT_RATIO) / 2 + BACKDROP_LABEL_PADDING / 2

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
function placeScenario(scenario: RingScenario): PlacedName[] {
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

  return placeNames(scenario.landmarks, extents, measureByLength)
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

  it('keeps all equal-hop claims at a shared intermediate node when assigning descendants', () => {
    const landmarks: BackdropLandmark[] = [
      { id: 'p1', name: 'A', x: -100, y: 0 },
      { id: 'p2', name: 'B', x: 100, y: 0 },
    ]
    const positions = new Map<string, ClusterNodePosition>([
      ['p1', { x: -100, y: 0, radius: 38 }],
      ['p2', { x: 100, y: 0, radius: 38 }],
      ['shared', { x: -80, y: 0, radius: 16 }],
      ['descendant', { x: 80, y: 0, radius: 16 }],
    ])
    const relationships: BackdropRelationship[] = [
      { source: 'p1', target: 'shared' },
      { source: 'p2', target: 'shared' },
      { source: 'shared', target: 'descendant' },
    ]

    const assignment = assignClusters(landmarks, positions, relationships)

    expect(assignment.get('shared')).toBe('p1')
    expect(assignment.get('descendant')).toBe('p2')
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
    const [placed] = placeNames([landmark], extents, measureByLength)

    // The label must sit in the gap (right of the pathogen). The nearest genes flank
    // the gap at ±75°.
    expect(placed.x).toBeGreaterThan(38)
    const direction = Math.atan2(placed.y, placed.x)
    expect(Math.abs(direction)).toBeLessThan((75 * Math.PI) / 180)
  })

  it.each([1, 2, 6, 12])(
    'keeps %i labels clear of every node circle and every other label',
    (pathogenCount) => {
      const scenario = ringScenario(pathogenCount)

      const placed = placeScenario(scenario)

      expect(placed).toHaveLength(pathogenCount)
      const boxes = placed.map((label) => {
        const landmark = scenario.landmarks.find((entry) => entry.id === label.id)
        return placedNameBox(label, measureByLength(landmark === undefined ? label.id : landmark.name))
      })
      for (let i = 0; i < placed.length; i += 1) {
        for (let j = i + 1; j < placed.length; j += 1) {
          expect(overlaps(boxes[i], boxes[j])).toBe(false)
        }
        for (const [nodeId, position] of scenario.positions) {
          const radius = position.radius ?? 38
          expect(
            circleOverlapsBox(position.x, position.y, radius, boxes[i]),
            `label ${placed[i].id} overlaps node ${nodeId}`,
          ).toBe(false)
        }
      }
    },
  )

  it('uses full field-card bounds for radial clearance and collision pushing', () => {
    const scenario = ringScenario(2, 380)
    const labelSizes = new Map(
      scenario.landmarks.map((landmark) => [
        landmark.id,
        { width: 720, height: 240, angularWidth: 420 },
      ]),
    )

    const placed = placeNames(
      scenario.landmarks,
      new Map(),
      measureByLength,
      64,
      labelSizes,
    )
    const compact = placeNames(scenario.landmarks, new Map(), measureByLength)

    expect(placed).toHaveLength(2)
    expect(placed.every((label) => label.ampleAngularSpace)).toBe(true)
    const boxes = placed.map((label) => ({
      left: label.x - label.width / 2 - BACKDROP_LABEL_PADDING / 2,
      right: label.x + label.width / 2 + BACKDROP_LABEL_PADDING / 2,
      top: label.y - label.height / 2 - BACKDROP_LABEL_PADDING / 2,
      bottom: label.y + label.height / 2 + BACKDROP_LABEL_PADDING / 2,
    }))
    expect(overlaps(boxes[0], boxes[1])).toBe(false)
    for (let index = 0; index < placed.length; index += 1) {
      const landmark = scenario.landmarks[index]
      const cardDistance = Math.hypot(placed[index].x - landmark.x, placed[index].y - landmark.y)
      const compactDistance = Math.hypot(compact[index].x - landmark.x, compact[index].y - landmark.y)
      expect(cardDistance).toBeGreaterThan(compactDistance)
      for (const position of scenario.positions.values()) {
        expect(circleOverlapsBox(position.x, position.y, position.radius ?? 38, boxes[index])).toBe(false)
      }
    }
  })

  it('marks tight pinned sectors as unsuitable for automatic field cards', () => {
    const landmarks: BackdropLandmark[] = [
      { id: 'p1', name: 'One', x: -100, y: 0 },
      { id: 'p2', name: 'Two', x: 100, y: 0 },
    ]
    const labelSizes = new Map(
      landmarks.map((landmark) => [
        landmark.id,
        { width: 420, height: 200, angularWidth: 420 },
      ]),
    )

    const placed = placeNames(landmarks, new Map(), measureByLength, 64, labelSizes)

    expect(placed.map((label) => label.ampleAngularSpace)).toEqual([false, false])
  })

  it('uses the given world font size for every name', () => {
    const scenario = ringScenario(3)

    const placed = placeNames(scenario.landmarks, new Map(), measureByLength, 40)

    expect(placed.map((name) => name.fontSize)).toEqual([40, 40, 40])
  })

  it('keeps each label centre closer to its own landmark than to any other', () => {
    const scenario = ringScenario(6)

    const placed = placeScenario(scenario)

    expect(placed).toHaveLength(6)
    const landmarkPixels = scenario.landmarks.map((landmark) => ({ x: landmark.x, y: landmark.y }))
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
      placeScenario(scenario)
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
