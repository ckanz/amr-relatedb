import {
  BACKDROP_LABEL_HEIGHT_RATIO,
  BACKDROP_WORLD_FONT_SIZE,
  type BackdropLandmark,
} from '../pathogenBackdrop'
import { BACKDROP_DEFAULT_NODE_WORLD_RADIUS } from './pipeline'

/** Extra clearance between a cluster's edge and its label, in world units. */
export const BACKDROP_LABEL_GAP = 16
/** Minimum empty space between two label boxes, in world units. */
export const BACKDROP_LABEL_PADDING = 12

/** An axis-aligned label box in world units. */
export interface LabelBox {
  left: number
  right: number
  top: number
  bottom: number
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/** The label's text box (without padding) centred on `(x, y)`. */
export function labelBox(x: number, y: number, width: number, fontSize: number): LabelBox {
  const height = fontSize * BACKDROP_LABEL_HEIGHT_RATIO
  return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 }
}

function paddedBox(box: LabelBox): LabelBox {
  const pad = BACKDROP_LABEL_PADDING / 2
  return { left: box.left - pad, right: box.right + pad, top: box.top - pad, bottom: box.bottom + pad }
}

// ---------------------------------------------------------------------------
// Pure cluster-aware placement (graph based)
// ---------------------------------------------------------------------------

/** An undirected visible relationship between two visible nodes. */
export interface BackdropRelationship {
  /** One endpoint node id. */
  source: string
  /** The other endpoint node id. */
  target: string
}

/** A node's world position and optional world radius, as seen by the cluster pass. */
export interface ClusterNodePosition {
  /** World (layout-space) x coordinate. */
  x: number
  /** World (layout-space) y coordinate. */
  y: number
  /**
   * World radius; defaults to `BACKDROP_DEFAULT_NODE_WORLD_RADIUS` where a radius is
   * required (extent and clearance math).
   */
  radius?: number
}

/**
 * Maps every non-pathogen node to the pinned pathogen it belongs to:
 *
 * - each node prefers the landmark it is connected to by the fewest hops (a
 *   level-synchronized multi-source BFS over the visible relationships, one level per
 *   hop, never expanding through another pathogen);
 * - ties (a gene shared by two pathogens at equal hop depth) go to the nearest landmark
 *   by layout distance, and exact distance ties keep the first claim in BFS order;
 * - nodes unreachable from any landmark are ignored (absent from the result).
 *
 * Landmarks themselves are never members. Single-owner components run in
 * O(nodes + relationships); equal-hop ties retain additional landmark claims.
 *
 * @returns A map from non-pathogen node id to its landmark (pathogen) node id.
 */
export function assignClusters(
  landmarks: ReadonlyArray<BackdropLandmark>,
  nodePositions: ReadonlyMap<string, ClusterNodePosition>,
  relationships: ReadonlyArray<BackdropRelationship>,
): ReadonlyMap<string, string> {
  const landmarkIds = new Set(landmarks.map((landmark) => landmark.id))

  const adjacency = new Map<string, string[]>()
  for (const relationship of relationships) {
    if (!nodePositions.has(relationship.source) || !nodePositions.has(relationship.target)) {
      continue
    }
    for (const [from, to] of [
      [relationship.source, relationship.target],
      [relationship.target, relationship.source],
    ]) {
      const neighbours = adjacency.get(from)
      if (neighbours === undefined) {
        adjacency.set(from, [to])
      } else {
        neighbours.push(to)
      }
    }
  }

  interface Claim {
    hops: number
    landmarkId: string
  }
  const claims = new Map<string, Claim>()
  // All landmark claims tied at each node's shortest hop depth. Keeping every tied
  // claimant lets descendants resolve their own geometric tie independently.
  const owners = new Map<string, string[]>()
  for (const landmark of landmarks) {
    if (nodePositions.has(landmark.id)) {
      owners.set(landmark.id, [landmark.id])
    }
  }
  const anchors = new Map<string, { x: number; y: number }>()
  for (const landmark of landmarks) {
    anchors.set(landmark.id, nodePositions.get(landmark.id) ?? { x: landmark.x, y: landmark.y })
  }

  let frontier = [...owners.keys()]
  let level = 0
  while (frontier.length > 0) {
    level += 1
    // Claims discovered at this hop level, retaining the nearest distance from
    // each landmark and the insertion order used for exact-distance ties.
    const levelClaims = new Map<string, Map<string, number>>()
    const nextMarked = new Set<string>()
    const next: string[] = []
    for (const nodeId of frontier) {
      const claimantIds = owners.get(nodeId)
      if (claimantIds === undefined) {
        continue
      }
      for (const landmarkId of claimantIds) {
        const anchor = anchors.get(landmarkId)
        if (anchor === undefined) {
          continue
        }
        for (const neighbour of adjacency.get(nodeId) ?? []) {
          // Other pathogens are landmarks of their own: never traverse or claim them.
          if (owners.has(neighbour) || landmarkIds.has(neighbour)) {
            continue
          }
          const position = nodePositions.get(neighbour)
          if (position === undefined) {
            continue
          }
          const distance = Math.hypot(position.x - anchor.x, position.y - anchor.y)
          const claimsForNode = levelClaims.get(neighbour) ?? new Map<string, number>()
          const existing = claimsForNode.get(landmarkId)
          if (existing === undefined || distance < existing) {
            claimsForNode.set(landmarkId, distance)
          }
          levelClaims.set(neighbour, claimsForNode)
          if (!nextMarked.has(neighbour)) {
            nextMarked.add(neighbour)
            next.push(neighbour)
          }
        }
      }
    }
    for (const [nodeId, claimsForNode] of levelClaims) {
      let landmarkId: string | undefined
      let nearest = Number.POSITIVE_INFINITY
      for (const [claimantId, distance] of claimsForNode) {
        if (distance < nearest) {
          landmarkId = claimantId
          nearest = distance
        }
      }
      if (landmarkId !== undefined) {
        claims.set(nodeId, { hops: level, landmarkId })
        owners.set(nodeId, [...claimsForNode.keys()])
      }
    }
    frontier = next
  }

  const assignment = new Map<string, string>()
  for (const [nodeId, claim] of claims) {
    assignment.set(nodeId, claim.landmarkId)
  }

  return assignment
}

/** Number of angular buckets in a cluster's directional extent profile. */
export const BACKDROP_ANGULAR_BUCKET_COUNT = 16

/** World-space footprint of one pathogen's cluster, used to keep its label outside. */
export interface ClusterExtent {
  /** Cluster centre (the landmark position) in world coordinates. */
  centerX: number
  /** Cluster centre (the landmark position) in world coordinates. */
  centerY: number
  /** Conservative circle radius in world units: the largest member reach. */
  radius: number
  /**
   * Angular profile: the maximum member reach (distance + member radius, world units)
   * per angular bucket, indexed like `bucketIndex`. 0 = no members in that direction.
   */
  buckets: number[]
  /** Optional conservative member bounds for cheap collision rejection (computed by `clusterExtent`). */
  bounds?: LabelBox
}

function bucketIndex(angle: number): number {
  const normalized = (angle + Math.PI) / (2 * Math.PI)
  const index = Math.floor(normalized * BACKDROP_ANGULAR_BUCKET_COUNT)
  return Math.min(BACKDROP_ANGULAR_BUCKET_COUNT - 1, Math.max(0, index))
}

/**
 * Cluster footprint around a pinned pathogen: at least a circle (centre = landmark,
 * radius = the largest member distance + member radius), plus an angular profile of
 * `BACKDROP_ANGULAR_BUCKET_COUNT` buckets for tighter placement. Pure and deterministic.
 *
 * @param landmark Position of the pinned pathogen (the cluster centre).
 * @param members Positions (and radii) of the cluster's member nodes, world coordinates.
 * @param nodeRadius Fallback radius for members without one, and the floor for the
 *   extent so the landmark's own node is always cleared.
 */
export function clusterExtent(
  landmark: { x: number; y: number },
  members: ReadonlyArray<ClusterNodePosition>,
  nodeRadius: number = BACKDROP_DEFAULT_NODE_WORLD_RADIUS,
): ClusterExtent {
  const buckets = new Array<number>(BACKDROP_ANGULAR_BUCKET_COUNT).fill(0)
  let radius = nodeRadius
  const bounds = {
    left: landmark.x - nodeRadius,
    right: landmark.x + nodeRadius,
    top: landmark.y - nodeRadius,
    bottom: landmark.y + nodeRadius,
  }
  for (const member of members) {
    const dx = member.x - landmark.x
    const dy = member.y - landmark.y
    const memberRadius = member.radius ?? nodeRadius
    const reach = Math.hypot(dx, dy) + memberRadius
    radius = Math.max(radius, reach)
    const bucket = bucketIndex(Math.atan2(dy, dx))
    buckets[bucket] = Math.max(buckets[bucket], reach)
    bounds.left = Math.min(bounds.left, member.x - memberRadius)
    bounds.right = Math.max(bounds.right, member.x + memberRadius)
    bounds.top = Math.min(bounds.top, member.y - memberRadius)
    bounds.bottom = Math.max(bounds.bottom, member.y + memberRadius)
  }

  return { centerX: landmark.x, centerY: landmark.y, radius, buckets, bounds }
}

/**
 * Outer reach (world units) of a cluster along one direction: the angular bucket's
 * maximum member reach, floored at the landmark's own node radius so the label never
 * sits on the pathogen node itself, even in an empty direction.
 */
export function extentAt(
  extent: ClusterExtent,
  angle: number,
  nodeRadius: number = BACKDROP_DEFAULT_NODE_WORLD_RADIUS,
): number {
  return Math.max(nodeRadius, extent.buckets[bucketIndex(angle)] ?? 0)
}

/** Width and height used by radial collision avoidance for one semantic label. */
export interface BackdropLabelSize {
  /** Conservative label width in world units. */
  width: number
  /** Conservative label height in world units. */
  height: number
  /** Width used to decide whether the pinned ring has ample angular space. */
  angularWidth?: number
}

/** A placed pathogen name in world (layout) coordinates. */
export interface PlacedName {
  /** Landmark (pathogen) id the label belongs to. */
  id: string
  /** Label centre x in world units. */
  x: number
  /** Label centre y in world units. */
  y: number
  /** Font size in world units; it scales with zoom exactly like the graph. */
  fontSize: number
  /** Conservative collision width in world units. */
  width: number
  /** Conservative collision height in world units. */
  height: number
  /** Whether the ring sector can accommodate a Resistome Field Card. */
  ampleAngularSpace: boolean
}

/** Angle step between candidate label directions (15°). */
export const BACKDROP_NAME_ANGLE_STEP = Math.PI / 12
/** Candidate directions sampled per outward push (24 × 15° covers the full circle). */
export const BACKDROP_NAME_ANGLE_CANDIDATES = 24
/** Extra outward pushes tried after every angle failed (0 = candidate distance only). */
export const BACKDROP_NAME_MAX_PUSHES = 2

/**
 * Preferred label direction for one landmark: outward from the ring centre (the
 * origin) when the landmark sits on a ring, and — for a single landmark or a landmark
 * at the origin — the angular bucket with the smallest extent (the open space),
 * defaulting to "below" when no direction is more open than another.
 */
function preferredAngle(extent: ClusterExtent, landmarkCount: number): number {
  const fromRingCentre = Math.hypot(extent.centerX, extent.centerY)
  if (landmarkCount === 1 || fromRingCentre < 1e-9) {
    let best = 0
    let bestValue = Infinity
    let uniform = true
    const first = extent.buckets[0]
    for (let index = 0; index < extent.buckets.length; index += 1) {
      const value = extent.buckets[index]
      if (value !== first) {
        uniform = false
      }
      if (value < bestValue) {
        bestValue = value
        best = index
      }
    }
    if (uniform) {
      return Math.PI / 2
    }

    return (best + 0.5) * ((2 * Math.PI) / BACKDROP_ANGULAR_BUCKET_COUNT) - Math.PI
  }

  return Math.atan2(extent.centerY, extent.centerX)
}

/** Squared distance from a point to the nearest point of a box (0 when inside). */
function distanceToBoxSquared(x: number, y: number, box: LabelBox): number {
  const nearestX = Math.max(box.left, Math.min(x, box.right))
  const nearestY = Math.max(box.top, Math.min(y, box.bottom))
  const dx = nearestX - x
  const dy = nearestY - y

  return dx * dx + dy * dy
}

/**
 * Whether a label box overlaps a cluster: the nearest box point must lie beyond the
 * cluster's maximum reach across every angular bucket the box's corners span. The
 * reach is floored at the landmark's own node radius, so the box also clears the
 * pathogen node itself.
 */
function boxOverlapsExtent(box: LabelBox, extent: ClusterExtent, nodeRadius: number): boolean {
  if (extent.bounds !== undefined && !boxesOverlap(box, extent.bounds)) {
    return false
  }
  const centreX = extent.centerX
  const centreY = extent.centerY
  const distanceSquared = distanceToBoxSquared(centreX, centreY, box)
  if (distanceSquared === 0) {
    return true
  }
  // The conservative circle is a cheap rejection for the own cluster as well as the
  // other clusters. Avoiding four atan2 calls per rejected candidate matters on rings.
  if (distanceSquared >= extent.radius * extent.radius) {
    return false
  }

  // Angular span of the box as seen from the cluster centre: the corners of a convex
  // box around an outside point always fit inside a half circle, found by removing
  // the largest gap between the sorted corner angles.
  const angles = [
    Math.atan2(box.top - centreY, box.left - centreX),
    Math.atan2(box.top - centreY, box.right - centreX),
    Math.atan2(box.bottom - centreY, box.right - centreX),
    Math.atan2(box.bottom - centreY, box.left - centreX),
  ].sort((a, b) => a - b)
  let maxGap = -1
  let spanStart = 0
  for (let index = 0; index < angles.length; index += 1) {
    const wrapped = index + 1 === angles.length
    const next = angles[(index + 1) % angles.length] + (wrapped ? 2 * Math.PI : 0)
    const gap = next - angles[index]
    if (gap > maxGap) {
      maxGap = gap
      spanStart = next
    }
  }
  const spanEnd = spanStart + (2 * Math.PI - maxGap)

  const bucketWidth = (2 * Math.PI) / BACKDROP_ANGULAR_BUCKET_COUNT
  let maxReach = 0
  for (let index = 0; index < BACKDROP_ANGULAR_BUCKET_COUNT; index += 1) {
    const low = index * bucketWidth - Math.PI
    const high = low + bucketWidth
    // Test the span both ways around ±π so wrapped spans still hit their buckets.
    const covered =
      (spanEnd > low && spanStart < high) ||
      (spanEnd - 2 * Math.PI > low && spanStart - 2 * Math.PI < high)
    if (covered) {
      maxReach = Math.max(maxReach, extent.buckets[index])
    }
  }

  const reach = Math.max(nodeRadius, maxReach)
  return distanceSquared < reach * reach
}

/**
 * Pure cluster-aware name placement in world coordinates, run once per settled
 * layout: each pinned pathogen's name is placed just outside its own cluster so
 * genes, drug classes, and mechanisms never cover it. The result is independent of
 * the viewport, so the names behave like text printed on a map: they pan and scale
 * with the graph and never move on their own.
 *
 * The preferred direction is outward from the ring centre (or, for a single landmark /
 * a landmark at the origin, the most open angular bucket, defaulting to below). The
 * candidate distance clears the cluster's extent along that direction plus the
 * label's own box and a gap. When a candidate box would overlap any cluster (own or
 * other) or an already placed label, the next candidate angles (±15°, ±30°, …) are
 * tried before pushing further outward, capped at `BACKDROP_NAME_MAX_PUSHES` pushes;
 * the first acceptable candidate wins, else the preferred one. A landmark with no
 * entry in `clusters` is treated as an empty cluster at its pinned position.
 *
 * Deterministic: landmarks are processed in input order with fixed candidate angles.
 *
 * @param landmarks Pinned pathogen landmarks to label.
 * @param clusters Cluster extents per landmark id, world coordinates.
 * @param measure Text measurer `(name, fontSize) => width`, in the same units.
 * @param fontSize World font size shared by every name.
 * @param labelSizes Optional semantic label/card bounds; omitted entries use the plain name box.
 * @param unassignedNodes Visible nodes not represented by a cluster extent, also avoided.
 * @returns One placement per landmark: label centre, font size, bounds, and angular capacity.
 */
export function placeNames(
  landmarks: ReadonlyArray<BackdropLandmark>,
  clusters: ReadonlyMap<string, ClusterExtent>,
  measure: (name: string, fontSize: number) => number,
  fontSize: number = BACKDROP_WORLD_FONT_SIZE,
  labelSizes?: ReadonlyMap<string, BackdropLabelSize>,
  unassignedNodes: ReadonlyArray<ClusterNodePosition> = [],
): PlacedName[] {
  const nodeRadius = BACKDROP_DEFAULT_NODE_WORLD_RADIUS
  const entries = landmarks.map((landmark) => ({
    landmark,
    extent:
      clusters.get(landmark.id) ?? clusterExtent({ x: landmark.x, y: landmark.y }, [], nodeRadius),
    size: labelSizes?.get(landmark.id) ?? {
      width: measure(landmark.name, fontSize),
      height: fontSize * BACKDROP_LABEL_HEIGHT_RATIO,
    },
  }))

  const placed: Array<{ name: PlacedName; box: LabelBox }> = []
  for (const entry of entries) {
    const { landmark, extent, size } = entry
    const halfWidth = size.width / 2 + BACKDROP_LABEL_PADDING / 2
    const halfHeight = size.height / 2 + BACKDROP_LABEL_PADDING / 2
    const preferred = preferredAngle(extent, entries.length)
    const pushStep = extent.radius + Math.hypot(halfWidth, halfHeight)
    const ringRadius = Math.hypot(landmark.x, landmark.y)
    const angularWidth = size.angularWidth ?? size.width
    const ampleAngularSpace = entries.length === 1 ||
      (entries.length > 1 && ringRadius > 0 &&
        2 * ringRadius * Math.sin(Math.PI / entries.length) >=
          angularWidth + BACKDROP_LABEL_PADDING * 2)

    const accepts = (box: LabelBox): boolean => {
      if (boxOverlapsExtent(box, extent, nodeRadius)) {
        return false
      }
      for (const node of unassignedNodes) {
        const radius = node.radius ?? nodeRadius
        if (distanceToBoxSquared(node.x, node.y, box) < radius * radius) {
          return false
        }
      }
      for (const other of entries) {
        if (other === entry) {
          continue
        }
        // Cheap conservative pre-filter: outside the other cluster's bounding circle
        // the label cannot overlap it, so the precise angular check only runs nearby.
        if (
          distanceToBoxSquared(other.extent.centerX, other.extent.centerY, box) >=
          other.extent.radius * other.extent.radius
        ) {
          continue
        }
        if (boxOverlapsExtent(box, other.extent, nodeRadius)) {
          return false
        }
      }
      return placed.every((previous) => !boxesOverlap(box, previous.box))
    }

    let chosen: { x: number; y: number; box: LabelBox } | null = null
    let fallback: { x: number; y: number; box: LabelBox } | null = null
    candidateLoop: for (let push = 0; push <= BACKDROP_NAME_MAX_PUSHES; push += 1) {
      for (let step = 0; step < BACKDROP_NAME_ANGLE_CANDIDATES; step += 1) {
        const spread = step === 0 ? 0 : (step % 2 === 1 ? 1 : -1) * Math.ceil(step / 2)
        const angle = preferred + spread * BACKDROP_NAME_ANGLE_STEP
        const dirX = Math.cos(angle)
        const dirY = Math.sin(angle)
        // Clear the cluster's extent along this direction (support-function separation
        // for the label box) plus the gap, so the box starts outside every member node.
        const clearance = extentAt(extent, angle, nodeRadius) + BACKDROP_LABEL_GAP + push * pushStep
        const distance = clearance + halfWidth * Math.abs(dirX) + halfHeight * Math.abs(dirY)
        const x = extent.centerX + dirX * distance
        const y = extent.centerY + dirY * distance
        const height = size.height
        const box = paddedBox({
          left: x - size.width / 2,
          right: x + size.width / 2,
          top: y - height / 2,
          bottom: y + height / 2,
        })
        fallback ??= { x, y, box }
        if (accepts(box)) {
          chosen = { x, y, box }
          break candidateLoop
        }
      }
    }

    const winner = chosen ?? fallback
    if (winner !== null) {
      placed.push({
        name: {
          id: landmark.id,
          x: winner.x,
          y: winner.y,
          fontSize,
          width: size.width,
          height: size.height,
          ampleAngularSpace,
        },
        box: winner.box,
      })
    }
  }

  return placed.map((entry) => entry.name)
}
