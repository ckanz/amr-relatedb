/** Number of vertical strips used to approximate a circle–box intersection area. */
const COVERAGE_STRIPS = 12

/** A CSS-pixel rectangle whose covered fraction is being measured. */
export interface LabelBox {
  left: number
  right: number
  top: number
  bottom: number
}

/** A CSS-pixel node circle that can cover part of a label box. */
export interface LabelCircle {
  /** Circle centre x in CSS pixels. */
  x: number
  /** Circle centre y in CSS pixels. */
  y: number
  /** Circle radius in CSS pixels. */
  radius: number
}

/**
 * Approximate intersection area (CSS px²) between one circle and one box,
 * integrated as fixed-width vertical strips: each strip contributes the part of
 * the circle's vertical chord that lies inside the box. Pure and deterministic.
 */
function circleBoxArea(box: LabelBox, circle: LabelCircle): number {
  if (circle.radius <= 0) {
    return 0
  }

  const stripLeft = Math.max(box.left, circle.x - circle.radius)
  const stripRight = Math.min(box.right, circle.x + circle.radius)
  if (stripLeft >= stripRight) {
    return 0
  }

  const stripWidth = (stripRight - stripLeft) / COVERAGE_STRIPS
  let area = 0
  for (let index = 0; index < COVERAGE_STRIPS; index += 1) {
    const x = stripLeft + (index + 0.5) * stripWidth
    const deltaX = x - circle.x
    const chord = Math.sqrt(Math.max(0, circle.radius * circle.radius - deltaX * deltaX))
    const top = Math.max(box.top, circle.y - chord)
    const bottom = Math.min(box.bottom, circle.y + chord)
    if (bottom > top) {
      area += (bottom - top) * stripWidth
    }
  }

  return area
}

/**
 * Fraction (0–1) of a label box covered by node circles: the summed
 * circle–box intersection areas — clamped so overlapping circles never report
 * more than full coverage — divided by the box area. Returns 0 for a label with
 * no nodes on it and ~1 for a label fully covered; partial overlaps land in
 * between. Pure, deterministic, and cheap enough to run per label per paint.
 */
export function labelCoverage(box: LabelBox, circles: ReadonlyArray<LabelCircle>): number {
  const boxArea = (box.right - box.left) * (box.bottom - box.top)
  if (boxArea <= 0) {
    return 0
  }

  let covered = 0
  for (const circle of circles) {
    covered += circleBoxArea(box, circle)
  }

  return Math.min(1, covered / boxArea)
}

/**
 * Largest fraction (0–1) of any single node circle that lies inside the label
 * box. Complements {@link labelCoverage}: a small node sitting squarely on a
 * long name covers little of the box's area but is still fully "on top" of the
 * text, and should fade it just as much. Returns 0 when no circle touches the box.
 */
export function nodeOverlap(box: LabelBox, circles: ReadonlyArray<LabelCircle>): number {
  let worst = 0
  for (const circle of circles) {
    const circleArea = Math.PI * circle.radius * circle.radius
    if (circleArea <= 0) {
      continue
    }
    worst = Math.max(worst, Math.min(1, circleBoxArea(box, circle) / circleArea))
  }

  return worst
}

/** Alpha floor for a fully node-covered label, as a fraction of the normal alpha. */
export const BACKDROP_LABEL_ALPHA_FLOOR = 0.25

/**
 * Paint alpha multiplier for one label given its node coverage: 1 (the existing
 * alpha) when no node overlaps, easing linearly down to
 * {@link BACKDROP_LABEL_ALPHA_FLOOR} as coverage grows to 1. The floor keeps a
 * fully covered name visible — faded, never invisible.
 */
export function fadedAlpha(coverage: number, floor: number = BACKDROP_LABEL_ALPHA_FLOOR): number {
  const clamped = Math.min(1, Math.max(0, coverage))

  return 1 - (1 - floor) * clamped
}
