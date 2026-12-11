import type { BackdropLandmark } from '../pathogenBackdrop'
import {
  assignClusters,
  type BackdropRelationship,
  type ClusterNodePosition,
} from './namePlacement'
import type { BackdropNodeSnapshot } from './pipeline'

/** Cluster scene for one paint: the cached assignment plus whether it was recomputed. */
export interface ClusterScene {
  /** Maps every assigned non-pathogen node id to its landmark (pathogen) id. */
  assignments: ReadonlyMap<string, string>
  /**
   * True when the graph identity changed since the previous call and the assignment was
   * recomputed. Painters use it to snap labels instead of easing (first paint after a
   * graph change).
   */
  changed: boolean
}

/**
 * Reads the cluster scene for one backdrop paint. The assignment only depends on the
 * graph identity — the pinned landmarks, the set of positioned nodes, and the visible
 * relationships — so it is computed once per graph/pin change and cached while the
 * layout moves the positions frame by frame.
 */
export type ClusterSceneReader = (
  landmarks: ReadonlyArray<BackdropLandmark>,
  nodes: ReadonlyMap<string, BackdropNodeSnapshot>,
  relationships: ReadonlyArray<BackdropRelationship>,
) => ClusterScene

/** True when `nodes` holds exactly `ids`, in order, without allocating per call. */
function hasSameNodeIds(nodes: ReadonlyMap<string, unknown>, ids: ReadonlyArray<string>): boolean {
  if (nodes.size !== ids.length) {
    return false
  }

  let index = 0
  for (const id of nodes.keys()) {
    if (id !== ids[index]) {
      return false
    }
    index += 1
  }

  return true
}

/**
 * Creates a cached {@link ClusterSceneReader} around `assignClusters` (injectable for
 * tests). Recomputing is O(nodes + relationships), so the reader reruns it only when
 * the landmark or relationship arrays change identity or the positioned node ids
 * change — never per paint while positions move.
 */
export function createClusterAssigner(
  assign: typeof assignClusters = assignClusters,
): ClusterSceneReader {
  // Landmarks and relationships are memoized by the canvas, so reference equality
  // identifies them; the node map is rebuilt every paint, so its ids are compared.
  let cachedLandmarks: ReadonlyArray<BackdropLandmark> | null = null
  let cachedRelationships: ReadonlyArray<BackdropRelationship> | null = null
  let cachedNodeIds: string[] = []
  let assignments: ReadonlyMap<string, string> = new Map()

  return (landmarks, nodes, relationships) => {
    if (
      landmarks === cachedLandmarks &&
      relationships === cachedRelationships &&
      hasSameNodeIds(nodes, cachedNodeIds)
    ) {
      return { assignments, changed: false }
    }

    cachedLandmarks = landmarks
    cachedRelationships = relationships
    cachedNodeIds = [...nodes.keys()]
    const positions = new Map<string, ClusterNodePosition>()
    for (const [id, node] of nodes) {
      positions.set(id, { x: node.x, y: node.y, radius: node.radius })
    }
    assignments = assign(landmarks, positions, relationships)

    return { assignments, changed: true }
  }
}
