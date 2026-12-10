import { describe, expect, it, vi } from 'vitest'
import type { BackdropLandmark } from '../../pathogenBackdrop'
import { assignClusters, type BackdropRelationship, type ClusterNodePosition } from '../namePlacement'
import type { BackdropNodeSnapshot } from '../pipeline'
import { createClusterAssigner } from '../clusterAssignments'

const landmarks: BackdropLandmark[] = [
  { id: 'p1', name: 'A', x: -380, y: 0 },
  { id: 'p2', name: 'B', x: 380, y: 0 },
]

const nodes = new Map<string, BackdropNodeSnapshot>([
  ['p1', { x: -380, y: 0, radius: 38 }],
  ['p2', { x: 380, y: 0, radius: 38 }],
  ['g1', { x: -380, y: 120, radius: 16 }],
])

const relationships: BackdropRelationship[] = [
  { source: 'p1', target: 'g1' },
]

describe('createClusterAssigner', () => {
  it('returns the assignClusters result and reports the first read as changed', () => {
    const assign = vi.fn(assignClusters)
    const reader = createClusterAssigner(assign)

    const scene = reader(landmarks, nodes, relationships)

    expect(assign).toHaveBeenCalledTimes(1)
    expect(scene.changed).toBe(true)
    expect(scene.assignments.get('g1')).toBe('p1')
  })

  it('caches the assignment across paints while only positions move', () => {
    const assign = vi.fn(assignClusters)
    const reader = createClusterAssigner(assign)

    reader(landmarks, nodes, relationships)
    // The layout moved every node: same graph identity, so no recompute.
    const moved = new Map(nodes)
    moved.set('g1', { x: -380, y: -120, radius: 16 })
    const second = reader(landmarks, moved, relationships)

    expect(assign).toHaveBeenCalledTimes(1)
    expect(second.changed).toBe(false)
    expect(second.assignments.get('g1')).toBe('p1')
  })

  it('recomputes when the positioned node set changes (expansion)', () => {
    const assign = vi.fn(assignClusters)
    const reader = createClusterAssigner(assign)

    reader(landmarks, nodes, relationships)
    const expanded = new Map(nodes)
    expanded.set('g2', { x: -380, y: -120, radius: 16 })
    const scene = reader(landmarks, expanded, [
      ...relationships,
      { source: 'p1', target: 'g2' },
    ])

    expect(assign).toHaveBeenCalledTimes(2)
    expect(scene.changed).toBe(true)
    expect(scene.assignments.get('g2')).toBe('p1')
  })

  it('recomputes when the pinned landmarks change', () => {
    const assign = vi.fn(assignClusters)
    const reader = createClusterAssigner(assign)

    reader(landmarks, nodes, relationships)
    reader([...landmarks, { id: 'p3', name: 'C', x: 0, y: 380 }], nodes, relationships)

    expect(assign).toHaveBeenCalledTimes(2)
  })

  it('recomputes when the visible relationships change', () => {
    const assign = vi.fn(assignClusters)
    const reader = createClusterAssigner(assign)

    reader(landmarks, nodes, relationships)
    reader(landmarks, nodes, [])

    expect(assign).toHaveBeenCalledTimes(2)
  })

  it('passes live positions through to assignClusters', () => {
    const assign = vi.fn(assignClusters)
    const reader = createClusterAssigner(assign)

    reader(landmarks, nodes, relationships)

    const [passedLandmarks, passedPositions, passedRelationships] = assign.mock.calls[0]
    expect(passedLandmarks).toBe(landmarks)
    expect(passedRelationships).toBe(relationships)
    expect(passedPositions.get('g1')).toEqual<ClusterNodePosition>({
      x: -380,
      y: 120,
      radius: 16,
    })
  })
})
