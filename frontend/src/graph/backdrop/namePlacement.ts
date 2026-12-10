import {
  BACKDROP_LABEL_HEIGHT_RATIO,
  estimateLabelWidth,
  layoutToClientPosition,
  type BackdropLandmark,
  type BackdropViewport,
} from '../pathogenBackdrop'
import { BACKDROP_DEFAULT_NODE_WORLD_RADIUS, type BackdropNodeSnapshot } from './pipeline'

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
