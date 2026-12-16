import { describe, expect, it } from 'vitest'
import {
  BACKDROP_LABEL_ALPHA_FLOOR,
  fadedAlpha,
  labelCoverage,
  nodeOverlap,
  type LabelBox,
} from '../labelLegibility'

const box = (left: number, top: number, width: number, height: number): LabelBox => ({
  left,
  right: left + width,
  top,
  bottom: top + height,
})

describe('labelCoverage', () => {
  it('returns 0 for a label with no nodes on it', () => {
    expect(labelCoverage(box(0, 0, 200, 60), [])).toBe(0)
  })

  it('returns 0 for a node circle that misses the label entirely', () => {
    const label = box(0, 0, 200, 60)

    // Disjoint, both horizontally and vertically.
    expect(labelCoverage(label, [{ x: 500, y: 30, radius: 40 }])).toBe(0)
    // Near miss: the circle stops just short of the box edge.
    expect(labelCoverage(label, [{ x: -50, y: 30, radius: 49 }])).toBe(0)
    // A zero-radius circle covers nothing even when centred on the label.
    expect(labelCoverage(label, [{ x: 100, y: 30, radius: 0 }])).toBe(0)
  })

  it('returns ~1 for a label fully covered by a node circle', () => {
    const label = box(0, 0, 200, 60)

    // A circle far larger than the box, centred on it, swallows the whole label.
    expect(labelCoverage(label, [{ x: 100, y: 30, radius: 500 }])).toBeCloseTo(1, 6)
  })

  it('returns values in between for partial overlaps, growing with the overlap', () => {
    const label = box(0, 0, 200, 60)

    const half = labelCoverage(label, [{ x: 100, y: 30, radius: 30 }])
    const full = labelCoverage(label, [{ x: 100, y: 30, radius: 40 }])

    // Both circles overlap the box without covering it; the bigger one covers more.
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan(1)
    expect(full).toBeGreaterThan(half)
    expect(full).toBeLessThanOrEqual(1)
  })

  it('clamps overlapping circles at full coverage instead of exceeding 1', () => {
    const label = box(0, 0, 200, 60)
    const circles = [
      { x: 50, y: 30, radius: 500 },
      { x: 150, y: 30, radius: 500 },
    ]

    expect(labelCoverage(label, circles)).toBe(1)
  })

  it('returns 0 for a degenerate (zero-area) label box', () => {
    expect(labelCoverage(box(10, 10, 0, 60), [{ x: 10, y: 40, radius: 20 }])).toBe(0)
  })
})

describe('nodeOverlap', () => {
  it('returns 0 when no node touches the label', () => {
    const label = box(0, 0, 400, 60)

    expect(nodeOverlap(label, [])).toBe(0)
    expect(nodeOverlap(label, [{ x: 600, y: 30, radius: 20 }])).toBe(0)
  })

  it('returns ~1 for a small node sitting entirely on a long label', () => {
    const label = box(0, 0, 400, 60)
    const small = { x: 200, y: 30, radius: 12 }

    // Area coverage stays tiny, but the node is fully on top of the text.
    expect(labelCoverage(label, [small])).toBeLessThan(0.05)
    expect(nodeOverlap(label, [small])).toBeCloseTo(1, 2)
  })

  it('returns a partial value for a node straddling the label edge', () => {
    const value = nodeOverlap(box(0, 0, 400, 60), [{ x: 0, y: 30, radius: 12 }])

    expect(value).toBeGreaterThan(0.4)
    expect(value).toBeLessThan(0.6)
  })
})

describe('fadedAlpha', () => {
  it('keeps the existing alpha when nothing covers the label', () => {
    expect(fadedAlpha(0)).toBe(1)
  })

  it('fades a fully covered label to the floor and never fully invisible', () => {
    expect(fadedAlpha(1)).toBe(BACKDROP_LABEL_ALPHA_FLOOR)
    expect(fadedAlpha(1)).toBeGreaterThan(0)
  })

  it('blends linearly between full alpha and the floor for partial coverage', () => {
    expect(fadedAlpha(0.5)).toBeCloseTo(1 - (1 - BACKDROP_LABEL_ALPHA_FLOOR) * 0.5, 12)
    expect(fadedAlpha(0.25)).toBeGreaterThan(fadedAlpha(0.75))
  })

  it('clamps coverage outside 0–1 so the alpha stays within its range', () => {
    expect(fadedAlpha(-0.5)).toBe(1)
    expect(fadedAlpha(2)).toBe(BACKDROP_LABEL_ALPHA_FLOOR)
  })

  it('supports a custom floor', () => {
    expect(fadedAlpha(1, 0.4)).toBe(0.4)
    expect(fadedAlpha(0, 0.4)).toBe(1)
  })
})
