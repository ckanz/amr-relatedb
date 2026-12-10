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

/** Signature of the graph identity a cached assignment belongs to. */
function sceneSignature(
  landmarks: ReadonlyArray<BackdropLandmark>,
  nodes: ReadonlyMap<string, BackdropNodeSnapshot>,
  relationships: ReadonlyArray<BackdropRelationship>,
): string {
  const parts = [
    landmarks.map((landmark) => landmark.id).join('\u0000'),
    [...nodes.keys()].join('\u0000'),
    relationships
      .map((relationship) => `${relationship.source}\u0001${relationship.target}`)
      .join('\u0000'),
  ]

  return parts.join('\u0002')
}

/**
 * Creates a cached {@link ClusterSceneReader} around `assignClusters` (injectable for
 * tests). Recomputing is O(nodes + relationships), so the reader reruns it only when
 * the signature of landmark ids, positioned node ids, or relationships changes — never
 * per paint while positions move.
 */
export function createClusterAssigner(
  assign: typeof assignClusters = assignClusters,
): ClusterSceneReader {
  let signature: string | null = null
  let assignments: ReadonlyMap<string, string> = new Map()

  return (landmarks, nodes, relationships) => {
    const nextSignature = sceneSignature(landmarks, nodes, relationships)
    if (nextSignature !== signature) {
      signature = nextSignature
      const positions = new Map<string, ClusterNodePosition>()
      for (const [id, node] of nodes) {
        positions.set(id, { x: node.x, y: node.y, radius: node.radius })
      }
      assignments = assign(landmarks, positions, relationships)

      return { assignments, changed: true }
    }

    return { assignments, changed: false }
  }
}
