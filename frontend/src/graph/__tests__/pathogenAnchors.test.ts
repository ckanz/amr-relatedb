import { describe, expect, it } from 'vitest'
import type { GraphNode } from '../../types/amr'
import { computePathogenPinMap, pathogenRingRadius } from '../pathogenAnchors'

const pathogen = (id: string, name: string): GraphNode => ({
  id,
  label: 'Pathogen',
  properties: { name },
})

const gene = (id: string): GraphNode => ({
  id,
  label: 'ResistanceGene',
  properties: { name: id },
})

const pathogens = (count: number): GraphNode[] =>
  // Zero-padded names keep the lexicographic sort identical to the creation order.
  Array.from({ length: count }, (_, index) =>
    pathogen(`p${index}`, `Pathogen ${String(index).padStart(2, '0')}`),
  )

describe('computePathogenPinMap', () => {
  it('returns an empty map when disabled, even with pathogens present', () => {
    const result = computePathogenPinMap(pathogens(2), false)

    expect(result.size).toBe(0)
  })

  it('returns an empty map when there are no pathogens', () => {
    const result = computePathogenPinMap([gene('g1')], true)

    expect(result.size).toBe(0)
  })

  it('pins a single pathogen at the origin', () => {
    const pinMap = computePathogenPinMap([pathogen('p1', 'A'), gene('g1')], true)

    expect([...pinMap]).toEqual([['p1', { x: 0, y: 0 }]])
  })

  it('places two pathogens on horizontal poles ordered by name', () => {
    const pinMap = computePathogenPinMap(
      [pathogen('p_b', 'Escherichia coli'), pathogen('p_a', 'Klebsiella pneumoniae')],
      true,
    )

    expect(pinMap.get('p_b')).toEqual({ x: -380, y: 0 })
    expect(pinMap.get('p_a')).toEqual({ x: 380, y: 0 })
  })

  it('orders case-insensitively by name then by id', () => {
    const pinMap = computePathogenPinMap(
      [pathogen('p_2', 'alpha'), pathogen('p_1', 'Alpha')],
      true,
    )

    expect(pinMap.get('p_1')).toEqual({ x: -380, y: 0 })
    expect(pinMap.get('p_2')).toEqual({ x: 380, y: 0 })
  })

  it.each([3, 4, 5, 6, 7, 12])('spaces %i pathogens evenly on a ring starting at the top', (count) => {
    const nodes = pathogens(count)
    const pinMap = computePathogenPinMap(nodes, true)
    const radius = pathogenRingRadius(count, count)

    expect(pinMap.size).toBe(count)
    const first = pinMap.get('p0')!
    expect(first.x).toBeCloseTo(0)
    expect(first.y).toBeCloseTo(-radius)
    nodes.forEach((node, index) => {
      const position = pinMap.get(node.id)!
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / count
      expect(position.x).toBeCloseTo(radius * Math.cos(angle))
      expect(position.y).toBeCloseTo(radius * Math.sin(angle))
    })
  })

  it('grows the ring radius with the number of pathogens on a fixed-size graph', () => {
    const nodes = pathogens(12)
    const six = computePathogenPinMap(nodes.slice(0, 6), true)
    const twelve = computePathogenPinMap(nodes, true)

    expect(Math.abs(six.get('p0')!.y)).toBeCloseTo(pathogenRingRadius(6, 6))
    expect(Math.abs(twelve.get('p0')!.y)).toBeCloseTo(pathogenRingRadius(12, 12))
    expect(Math.abs(twelve.get('p0')!.y)).toBeGreaterThan(Math.abs(six.get('p0')!.y))
    // The per-pathogen spacing term only widens the ring when it is the larger term.
    expect(pathogenRingRadius(6, 3)).toBe(380)
    expect(pathogenRingRadius(6, 12)).toBeGreaterThan(pathogenRingRadius(6, 6))
  })

  it('grows the ring radius with the square root of the node count', () => {
    const fillers = (count: number) =>
      Array.from({ length: count }, (_, index) => gene(`g${index}`))
    const mid = computePathogenPinMap([...pathogens(3), ...fillers(97)], true)
    const huge = computePathogenPinMap([...pathogens(3), ...fillers(997)], true)

    // radius = max(380, sqrt(nodeCount) * 100)
    expect(mid.get('p0')!.y).toBeCloseTo(-1000)
    expect(huge.get('p0')!.y).toBeCloseTo(-(Math.sqrt(1000) * 100))
    // More nodes always produce a wider ring.
    expect(Math.abs(huge.get('p0')!.y)).toBeGreaterThan(Math.abs(mid.get('p0')!.y))
  })

  it('grows the two-pole offset with the square root of the node count', () => {
    const fillers = (count: number) =>
      Array.from({ length: count }, (_, index) => gene(`g${index}`))
    const sparse = computePathogenPinMap(pathogens(2), true)
    const huge = computePathogenPinMap([...pathogens(2), ...fillers(998)], true)

    // offset = max(380, sqrt(nodeCount) * 100)
    expect(sparse.get('p0')!.x).toBeCloseTo(-380)
    expect(huge.get('p0')!.x).toBeCloseTo(-(Math.sqrt(1000) * 100))
    expect(huge.get('p1')!.x).toBeCloseTo(Math.sqrt(1000) * 100)
  })
})
