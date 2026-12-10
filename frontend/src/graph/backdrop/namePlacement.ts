import {
  BACKDROP_LABEL_HEIGHT_RATIO,
  BACKDROP_MIN_FONT_PX,
  backdropFontSizePx,
  estimateLabelWidth,
  layoutToClientPosition,
  type BackdropLandmark,
  type BackdropViewport,
} from '../pathogenBackdrop'
import { BACKDROP_DEFAULT_NODE_WORLD_RADIUS, type BackdropNodeSnapshot, type BackdropObstacle } from './pipeline'

/** Extra clearance between a node edge and its label, in CSS pixels. */
export const BACKDROP_LABEL_GAP_PX = 10
/** Minimum empty space between two label boxes, in CSS pixels. */
export const BACKDROP_LABEL_PADDING_PX = 8
/**
 * World-space reach around a pathogen whose nodes form the cluster the label must
 * escape: every visible node within this distance is treated as an obstacle.
 */
export const BACKDROP_CLUSTER_REACH_WORLD = 900
/** Number of candidate directions sampled around a pathogen when placing its label. */
export const BACKDROP_LABEL_CANDIDATE_COUNT = 24
/**
 * Cost penalty for a candidate label box that overlaps a nearby node box. Weighted so
 * candidates that dodge the cluster always win over candidates that cover it.
 */
export const BACKDROP_NODE_OVERLAP_COST = 100
/** Cost penalty for a candidate label box that overlaps an already-placed label. */
export const BACKDROP_LABEL_OVERLAP_COST = 160
/** Cost penalty per CSS pixel of label box extending beyond the viewport. */
export const BACKDROP_OFFSCREEN_COST_PER_PX = 4
/** Outward-alignment bonus magnitude: candidates facing away from the cluster win ties. */
export const BACKDROP_OUTWARD_BONUS = 12
/** Label alpha when a node still overlaps the label at its best position. */
export const BACKDROP_FADED_LABEL_ALPHA = 0.35
/** Extra margin, in CSS pixels, around node boxes used for the overlap fade. */
export const BACKDROP_NODE_FADE_MARGIN_PX = 4
/** Font shrink factor applied per fitting attempt when labels collide. */
export const BACKDROP_FIT_SHRINK = 0.82
/** Maximum number of font-fitting attempts before accepting the smallest font. */
export const BACKDROP_FIT_ATTEMPTS = 12

/** A fully placed backdrop label in screen space, ready to halo and fill. */
export interface PlacedLabel {
  /** Landmark (pathogen) id the label belongs to. */
  id: string
  /** Painted text. */
  name: string
  /** Label center x in CSS pixels. */
  centerX: number
  /** Label center y in CSS pixels. */
  centerY: number
  /** Text width in CSS pixels. */
  width: number
  /** Text box height in CSS pixels. */
  height: number
  /** Paint alpha multiplier: 1 when clear of nodes, reduced when a node overlaps. */
  alpha: number
}

/** Inputs for the pure cluster-aware placement algorithm. */
export interface LabelPlacementOptions {
  /** Pinned pathogen landmarks to label, in deterministic paint order. */
  landmarks: ReadonlyArray<BackdropLandmark>
  /** Current viewport used to project layout space onto CSS pixels. */
  viewport: BackdropViewport
  /** Live node positions and radii; the cluster and label obstacles come from here. */
  nodes: ReadonlyMap<string, BackdropNodeSnapshot>
  /** Label font size in CSS pixels. */
  fontSize: number
  /** Optional text measurer; falls back to a glyph-count estimate (e.g. in jsdom). */
  measureWidth?: (name: string, fontSize: number) => number
}

interface ScreenBox {
  left: number
  right: number
  top: number
  bottom: number
}

function boxesOverlap(a: ScreenBox, b: ScreenBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

function makeLabelBox(
  centerX: number,
  centerY: number,
  width: number,
  height: number,
): ScreenBox {
  const halfWidth = width / 2 + BACKDROP_LABEL_PADDING_PX / 2
  const halfHeight = height / 2 + BACKDROP_LABEL_PADDING_PX / 2

  return {
    left: centerX - halfWidth,
    right: centerX + halfWidth,
    top: centerY - halfHeight,
    bottom: centerY + halfHeight,
  }
}

/** CSS-pixel node box (with fade margin) used for obstacle and overlap-fade tests. */
function nodeBox(node: { x: number; y: number; radiusPx: number }): ScreenBox {
  const reach = node.radiusPx + BACKDROP_NODE_FADE_MARGIN_PX

  return {
    left: node.x - reach,
    right: node.x + reach,
    top: node.y - reach,
    bottom: node.y + reach,
  }
}

function boxOverhang(box: ScreenBox, viewport: BackdropViewport): number {
  const horizontal = Math.max(0, -box.left) + Math.max(0, box.right - viewport.width)
  const vertical = Math.max(0, -box.top) + Math.max(0, box.bottom - viewport.height)

  return horizontal + vertical
}

/**
 * Cluster-aware label placement (pure): each pinned pathogen's name is placed just
 * outside its node, on the side facing away from the pathogen's cluster, using live
 * node positions so genes, drug classes, and mechanisms never cover the name.
 *
 * For every landmark the algorithm samples candidate directions around the node,
 * scores each candidate label box by node overlaps, collisions with already-placed
 * labels, off-viewport overhang, and alignment with the outward cluster direction,
 * then keeps the cheapest candidate. When every candidate overlaps a node (a dense
 * cluster fills the whole ring), the label keeps its best position and is faded via
 * `alpha` instead of being hidden.
 *
 * Placement runs on landmarks in order with fixed candidate angles, so the result is
 * fully deterministic.
 */
export function placeBackdropLabels({
  landmarks,
  viewport,
  nodes,
  fontSize,
  measureWidth,
}: LabelPlacementOptions): PlacedLabel[] {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  const measure = measureWidth ?? estimateLabelWidth
  const height = fontSize * BACKDROP_LABEL_HEIGHT_RATIO
  const liveNodes = [...nodes.values()]

  const placed: PlacedLabel[] = []
  for (const landmark of landmarks) {
    // Live positions win: the label must clear nodes where they actually are, not
    // where the pin map put them before the latest layout step.
    const live = nodes.get(landmark.id)
    const worldX = live?.x ?? landmark.x
    const worldY = live?.y ?? landmark.y
    const nodeScreen = layoutToClientPosition(worldX, worldY, viewport)
    const radiusPx = (live?.radius ?? BACKDROP_DEFAULT_NODE_WORLD_RADIUS) * cssZoom

    // Cluster obstacles: every visible node near this pathogen, in screen space.
    const obstacles: ScreenBox[] = []
    let centroidX = 0
    let centroidY = 0
    for (const node of liveNodes) {
      if (node === live) {
        continue
      }
      const dx = node.x - worldX
      const dy = node.y - worldY
      if (dx * dx + dy * dy <= BACKDROP_CLUSTER_REACH_WORLD * BACKDROP_CLUSTER_REACH_WORLD) {
        const nodeScreenPosition = layoutToClientPosition(node.x, node.y, viewport)
        obstacles.push(
          nodeBox({
            x: nodeScreenPosition.x,
            y: nodeScreenPosition.y,
            radiusPx: node.radius * cssZoom,
          }),
        )
        centroidX += dx
        centroidY += dy
      }
    }

    // Outward direction: away from the cluster centroid. A pathogen with no nearby
    // nodes (or an exactly-centered one) places its name below the node.
    const centroidDistance = Math.hypot(centroidX, centroidY)
    const outwardX = centroidDistance === 0 ? 0 : -centroidX / centroidDistance
    const outwardY = centroidDistance === 0 ? 1 : -centroidY / centroidDistance

    const width = measure(landmark.name, fontSize)
    const halfWidth = width / 2 + BACKDROP_LABEL_PADDING_PX / 2
    const halfHeight = height / 2 + BACKDROP_LABEL_PADDING_PX / 2
    const nodeReach = radiusPx + BACKDROP_NODE_FADE_MARGIN_PX
    let best: { box: ScreenBox; centerX: number; centerY: number; cost: number } | null = null
    for (let index = 0; index < BACKDROP_LABEL_CANDIDATE_COUNT; index += 1) {
      const angle = (2 * Math.PI * index) / BACKDROP_LABEL_CANDIDATE_COUNT
      const dirX = Math.cos(angle)
      const dirY = Math.sin(angle)
      // Offset just far enough that the label box clears the node box along this
      // direction (support-function separation), plus the map-label gap.
      const distance =
        nodeReach * (Math.abs(dirX) + Math.abs(dirY)) +
        BACKDROP_LABEL_GAP_PX +
        halfWidth * Math.abs(dirX) +
        halfHeight * Math.abs(dirY)
      const centerX = nodeScreen.x + dirX * distance
      const centerY = nodeScreen.y + dirY * distance
      const box = makeLabelBox(centerX, centerY, width, height)

      let cost = 0
      for (const obstacle of obstacles) {
        if (boxesOverlap(box, obstacle)) {
          cost += BACKDROP_NODE_OVERLAP_COST
        }
      }
      for (const other of placed) {
        if (boxesOverlap(box, makeLabelBox(other.centerX, other.centerY, other.width, other.height))) {
          cost += BACKDROP_LABEL_OVERLAP_COST
        }
      }
      const overhang = boxOverhang(box, viewport)
      if (overhang > 0) {
        cost += BACKDROP_OFFSCREEN_COST_PER_PX * overhang
      }
      cost -= BACKDROP_OUTWARD_BONUS * (dirX * outwardX + dirY * outwardY)

      if (best === null || cost < best.cost) {
        best = { box, centerX, centerY, cost }
      }
    }

    if (best === null) {
      continue
    }

    // Overlap fade: when the best position still covers a node, keep the label but
    // fade it so the graph reads through the text.
    const winner = best
    const faded = obstacles.some((obstacle) => boxesOverlap(winner.box, obstacle))
    placed.push({
      id: landmark.id,
      name: landmark.name,
      centerX: winner.centerX,
      centerY: winner.centerY,
      width,
      height,
      alpha: faded ? BACKDROP_FADED_LABEL_ALPHA : 1,
    })
  }

  return placed
}

/** True when any two placed label boxes overlap (the fitting pass shrinks fonts until false). */
export function backdropLabelsOverlap(labels: ReadonlyArray<PlacedLabel>): boolean {
  for (let i = 0; i < labels.length; i += 1) {
    const a = makeLabelBox(labels[i].centerX, labels[i].centerY, labels[i].width, labels[i].height)
    for (let j = i + 1; j < labels.length; j += 1) {
      const b = makeLabelBox(
        labels[j].centerX,
        labels[j].centerY,
        labels[j].width,
        labels[j].height,
      )
      if (boxesOverlap(a, b)) {
        return true
      }
    }
  }

  return false
}

/** Placed labels plus the font size that fit them. */
export interface FittedLabels {
  /** Font size in CSS pixels used for the placement. */
  fontSize: number
  /** Placed, non-overlapping labels (or the smallest-font fallback). */
  labels: PlacedLabel[]
}

/**
 * Places labels with automatic font fitting: starts at the zoom-scaled font size and
 * shrinks it in fixed steps while labels still collide, down to the supplied minimum.
 * This keeps a comparison with many pinned pathogens readable (map labels shrink
 * rather than stack) and is a pure, deterministic post-process over
 * {@link placeBackdropLabels}.
 */
export function fitBackdropLabels(
  options: LabelPlacementOptions,
  minimumFontSize: number,
): FittedLabels {
  let fontSize = options.fontSize
  let labels = placeBackdropLabels({ ...options, fontSize })
  for (let attempt = 0; attempt < BACKDROP_FIT_ATTEMPTS; attempt += 1) {
    if (!backdropLabelsOverlap(labels) || fontSize <= minimumFontSize) {
      return { fontSize, labels }
    }
    fontSize = Math.max(minimumFontSize, fontSize * BACKDROP_FIT_SHRINK)
    labels = placeBackdropLabels({ ...options, fontSize })
  }

  return { fontSize, labels }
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
 * Landmarks themselves are never members. Runs in O(nodes + relationships).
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
  // Landmark each reached node spreads claims for (its own id for the landmarks).
  const owners = new Map<string, string>()
  for (const landmark of landmarks) {
    if (nodePositions.has(landmark.id)) {
      owners.set(landmark.id, landmark.id)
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
    // Claims discovered at this hop level, resolved to the nearest landmark.
    const levelClaims = new Map<string, { landmarkId: string; distance: number }>()
    const nextMarked = new Set<string>()
    const next: string[] = []
    for (const nodeId of frontier) {
      const landmarkId = owners.get(nodeId)
      if (landmarkId === undefined) {
        continue
      }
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
        const existing = levelClaims.get(neighbour)
        if (existing === undefined || distance < existing.distance) {
          levelClaims.set(neighbour, { landmarkId, distance })
        }
        if (!nextMarked.has(neighbour)) {
          nextMarked.add(neighbour)
          next.push(neighbour)
        }
      }
    }
    for (const [nodeId, claim] of levelClaims) {
      claims.set(nodeId, { hops: level, landmarkId: claim.landmarkId })
      owners.set(nodeId, claim.landmarkId)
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
  for (const member of members) {
    const dx = member.x - landmark.x
    const dy = member.y - landmark.y
    const reach = Math.hypot(dx, dy) + (member.radius ?? nodeRadius)
    radius = Math.max(radius, reach)
    const bucket = bucketIndex(Math.atan2(dy, dx))
    buckets[bucket] = Math.max(buckets[bucket], reach)
  }

  return { centerX: landmark.x, centerY: landmark.y, radius, buckets }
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

/** A placed pathogen name: label centre in CSS pixels and the font size used. */
export interface PlacedName {
  /** Landmark (pathogen) id the label belongs to. */
  id: string
  /** Label centre x in CSS pixels. */
  x: number
  /** Label centre y in CSS pixels. */
  y: number
  /** Font size in CSS pixels used for the label. */
  fontSize: number
}

/** Angle step between candidate label directions (15°). */
export const BACKDROP_NAME_ANGLE_STEP = Math.PI / 12
/** Candidate directions sampled per outward push (24 × 15° covers the full circle). */
export const BACKDROP_NAME_ANGLE_CANDIDATES = 24
/** Extra outward pushes tried after every angle failed (0 = candidate distance only). */
export const BACKDROP_NAME_MAX_PUSHES = 2
/** Horizontal margin kept free on each side of the viewport when fitting name fonts. */
export const BACKDROP_NAME_VIEWPORT_MARGIN_PX = 24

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

/** Distance from a point to the nearest point of a CSS-pixel box (0 when inside). */
function distanceToBox(x: number, y: number, box: ScreenBox): number {
  const nearestX = Math.max(box.left, Math.min(x, box.right))
  const nearestY = Math.max(box.top, Math.min(y, box.bottom))

  return Math.hypot(nearestX - x, nearestY - y)
}

/**
 * Whether a label box overlaps its own cluster: the nearest box point must lie beyond
 * the cluster's maximum reach across every angular bucket the box's corners span.
 * The reach is floored at the landmark's own node radius, so the box also clears the
 * pathogen node itself.
 */
function boxOverlapsExtent(
  box: ScreenBox,
  extent: ClusterExtent,
  centrePx: { x: number; y: number },
  cssZoom: number,
  nodeRadius: number,
): boolean {
  if (distanceToBox(centrePx.x, centrePx.y, box) === 0) {
    return true
  }

  // Angular span of the box as seen from the cluster centre: the corners of a convex
  // box around an outside point always fit inside a half circle, found by removing
  // the largest gap between the sorted corner angles.
  const angles = [
    { x: box.left, y: box.top },
    { x: box.right, y: box.top },
    { x: box.right, y: box.bottom },
    { x: box.left, y: box.bottom },
  ]
    .map((corner) => Math.atan2(corner.y - centrePx.y, corner.x - centrePx.x))
    .sort((a, b) => a - b)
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

  return distanceToBox(centrePx.x, centrePx.y, box) < Math.max(nodeRadius, maxReach) * cssZoom
}

/**
 * Pure cluster-aware name placement: places each pinned pathogen's name just outside
 * its own cluster so genes, drug classes, and mechanisms never cover it.
 *
 * For every landmark the candidate distance clears the cluster's extent in the
 * candidate direction plus the label's own box and gap; the preferred direction is
 * outward from the ring centre (or, for a single landmark / a landmark at the origin,
 * the most open angular bucket, defaulting to below). When a candidate box would
 * overlap any node circle (own or other clusters) or an already placed label, the next
 * candidate angles (±15°, ±30°, …) are tried before pushing further outward, capped at
 * `BACKDROP_NAME_MAX_PUSHES` pushes. Among acceptable candidates the one with the
 * least viewport overhang wins, with ties broken by the shortest distance from the
 * cluster, so wide names stay on screen and hug their cluster. A landmark with no
 * entry in `clusters` is treated as an empty cluster at its pinned position.
 *
 * Everything is deterministic: landmarks are processed in input order with fixed
 * candidate angles, so identical input always yields identical output. The shared font
 * is the zoom-scaled mural size, shrunk when needed so the widest name fits the
 * viewport width and then in fixed steps until every placed name is on screen (never
 * below the readable minimum).
 *
 * @param landmarks Pinned pathogen landmarks to label.
 * @param clusters Cluster extents per landmark id, world coordinates.
 * @param viewport Current viewport used to project world coordinates onto CSS pixels.
 * @param measure Injected text measurer `(name, fontSize) => width` in CSS pixels, so
 *   tests need no canvas.
 * @param obstacles Screen-space rectangles (floating UI panels) no label may cover.
 * @returns One placement per landmark: label centre in CSS pixels and the font size.
 */
export function placeNames(
  landmarks: ReadonlyArray<BackdropLandmark>,
  clusters: ReadonlyMap<string, ClusterExtent>,
  viewport: BackdropViewport,
  measure: (name: string, fontSize: number) => number,
  obstacles: ReadonlyArray<BackdropObstacle> = [],
): PlacedName[] {
  const cssZoom = viewport.zoom / viewport.devicePixelRatio
  const nodeRadius = BACKDROP_DEFAULT_NODE_WORLD_RADIUS

  const entries = landmarks.map((landmark) => {
    const extent =
      clusters.get(landmark.id) ??
      clusterExtent({ x: landmark.x, y: landmark.y }, [], nodeRadius)
    return {
      landmark,
      extent,
      centrePx: layoutToClientPosition(extent.centerX, extent.centerY, viewport),
    }
  })

  /** Places every landmark at one font size; reports the worst viewport overhang. */
  const placeAll = (fontSize: number): { names: PlacedName[]; overhang: number } => {
    const placed: Array<{ name: PlacedName; box: ScreenBox }> = []
    let worstOverhang = 0
    for (const entry of entries) {
      const { landmark, extent, centrePx } = entry
      const width = measure(landmark.name, fontSize)
      const halfWidth = width / 2 + BACKDROP_LABEL_PADDING_PX / 2
      const halfHeight =
        (fontSize * BACKDROP_LABEL_HEIGHT_RATIO) / 2 + BACKDROP_LABEL_PADDING_PX / 2
      const preferred = preferredAngle(extent, entries.length)
      const pushStep = extent.radius * cssZoom + Math.hypot(halfWidth, halfHeight)

      let fallback: { x: number; y: number; box: ScreenBox } | null = null
      let chosen: {
        x: number
        y: number
        box: ScreenBox
        overhang: number
        clearance: number
      } | null = null

      const accepts = (box: ScreenBox): boolean => {
        if (boxOverlapsExtent(box, extent, centrePx, cssZoom, nodeRadius)) {
          return false
        }
        for (const other of entries) {
          if (other === entry) {
            continue
          }
          // Cheap conservative pre-filter: outside the other cluster's bounding circle
          // the label cannot overlap it, so the precise angular check only runs for
          // candidates nearby. The full-circle test alone would reject every on-screen
          // candidate whenever two clusters interleave (shared genes and drug classes).
          if (
            distanceToBox(other.centrePx.x, other.centrePx.y, box) >=
            other.extent.radius * cssZoom
          ) {
            continue
          }
          if (boxOverlapsExtent(box, other.extent, other.centrePx, cssZoom, nodeRadius)) {
            return false
          }
        }
        for (const previous of placed) {
          if (boxesOverlap(box, previous.box)) {
            return false
          }
        }
        for (const obstacle of obstacles) {
          if (boxesOverlap(box, obstacle)) {
            return false
          }
        }

        return true
      }

      candidateLoop: for (let push = 0; push <= BACKDROP_NAME_MAX_PUSHES; push += 1) {
        for (let step = 0; step < BACKDROP_NAME_ANGLE_CANDIDATES; step += 1) {
          const spread = step === 0 ? 0 : (step % 2 === 1 ? 1 : -1) * Math.ceil(step / 2)
          const angle = preferred + spread * BACKDROP_NAME_ANGLE_STEP
          const dirX = Math.cos(angle)
          const dirY = Math.sin(angle)
          // Clear the cluster's extent along this direction (support-function separation
          // for the label box) plus the gap, so the box starts outside every member node.
          const clearance =
            extentAt(extent, angle, nodeRadius) * cssZoom +
            BACKDROP_LABEL_GAP_PX +
            push * pushStep
          const distance = clearance + halfWidth * Math.abs(dirX) + halfHeight * Math.abs(dirY)
          const x = centrePx.x + dirX * distance
          const y = centrePx.y + dirY * distance
          const box = makeLabelBox(x, y, width, fontSize * BACKDROP_LABEL_HEIGHT_RATIO)

          if (fallback === null) {
            fallback = { x, y, box }
          }

          if (accepts(box)) {
            // Among acceptable candidates prefer the one that stays on screen, then the
            // one closest to the cluster: a wide name at a large zoom can otherwise be
            // pushed off the canvas or flung far away even though a perpendicular
            // direction would fit right next to the pathogen. The first fully on-screen
            // candidate wins immediately, keeping dense graphs a single short scan.
            const overhang = boxOverhang(box, viewport)
            if (
              chosen === null ||
              overhang < chosen.overhang ||
              (overhang === chosen.overhang && clearance < chosen.clearance)
            ) {
              chosen = { x, y, box, overhang, clearance }
            }
            if (overhang === 0) {
              break candidateLoop
            }
          }
        }
      }

      const winner = chosen ?? fallback
      if (winner === null) {
        continue
      }
      worstOverhang = Math.max(worstOverhang, boxOverhang(winner.box, viewport))
      placed.push({
        name: { id: landmark.id, x: winner.x, y: winner.y, fontSize },
        box: winner.box,
      })
    }

    return { names: placed.map((entry) => entry.name), overhang: worstOverhang }
  }

  let fontSize = backdropFontSizePx(viewport)
  // Keep the widest name on screen: shrink the shared font until every name fits the
  // viewport width, so a deep zoom never clips a long pathogen name at the canvas edge.
  const availableWidth = Math.max(0, viewport.width - 2 * BACKDROP_NAME_VIEWPORT_MARGIN_PX)
  let widest = 0
  for (const landmark of landmarks) {
    widest = Math.max(widest, measure(landmark.name, fontSize))
  }
  if (widest > availableWidth && widest > 0) {
    fontSize = Math.max(BACKDROP_MIN_FONT_PX, (fontSize * availableWidth) / widest)
  }

  // Several long names at a deep zoom may not fit on screen together even at the
  // width-clamped font: shrink in fixed steps until every name is on screen (or the
  // readable minimum is reached), keeping the mural legible at any zoom.
  for (let attempt = 0; attempt < BACKDROP_FIT_ATTEMPTS; attempt += 1) {
    const { names, overhang } = placeAll(fontSize)
    if (overhang === 0 || fontSize <= BACKDROP_MIN_FONT_PX) {
      return names
    }
    fontSize = Math.max(BACKDROP_MIN_FONT_PX, fontSize * BACKDROP_FIT_SHRINK)
  }

  return placeAll(fontSize).names
}
