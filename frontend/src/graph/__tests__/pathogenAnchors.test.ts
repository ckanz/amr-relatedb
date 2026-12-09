import { describe, expect, it } from 'vitest'
import type { GraphNode } from '../../types/amr'
import { computePathogenPinMap, MAX_PINNED_PATHOGENS } from '../pathogenAnchors'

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
  Array.from({ length: count }, (_, index) => pathogen(`p${index}`, `Pathogen ${index}`))

describe('computePathogenPinMap', () => {
  it('caps pinning at six pathogens', () => {
    expect(MAX_PINNED_PATHOGENS).toBe(6)
  })

  it('returns an empty map when disabled, even with pathogens present', () => {
    const result = computePathogenPinMap(pathogens(2), false)

    expect(result.pinMap.size).toBe(0)
    expect(result.isAutoUnpinned).toBe(false)
  })

  it('returns an empty map when there are no pathogens', () => {
    const result = computePathogenPinMap([gene('g1')], true)

    expect(result.pinMap.size).toBe(0)
    expect(result.isAutoUnpinned).toBe(false)
  })

  it('pins a single pathogen at the origin', () => {
    const { pinMap, isAutoUnpinned } = computePathogenPinMap(
      [pathogen('p1', 'A'), gene('g1')],
      true,
    )

    expect([...pinMap]).toEqual([['p1', { x: 0, y: 0 }]])
    expect(isAutoUnpinned).toBe(false)
  })

  it('places two pathogens on horizontal poles ordered by name', () => {
    const { pinMap } = computePathogenPinMap(
      [pathogen('p_b', 'Escherichia coli'), pathogen('p_a', 'Klebsiella pneumoniae')],
      true,
    )

    expect(pinMap.get('p_b')).toEqual({ x: -380, y: 0 })
    expect(pinMap.get('p_a')).toEqual({ x: 380, y: 0 })
  })

  it('orders case-insensitively by name then by id', () => {
    const { pinMap } = computePathogenPinMap(
      [pathogen('p_2', 'alpha'), pathogen('p_1', 'Alpha')],
      true,
    )

    expect(pinMap.get('p_1')).toEqual({ x: -380, y: 0 })
    expect(pinMap.get('p_2')).toEqual({ x: 380, y: 0 })
  })

  it.each([3, 4, 5, 6])('spaces %i pathogens evenly on a ring starting at the top', (count) => {
    const nodes = pathogens(count)
    const { pinMap, isAutoUnpinned } = computePathogenPinMap(nodes, true)
    const radius = 380

    expect(isAutoUnpinned).toBe(false)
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

  it('grows the ring radius with the square root of the node count', () => {
    const fillers = (count: number) =>
      Array.from({ length: count }, (_, index) => gene(`g${index}`))
    const mid = computePathogenPinMap([...pathogens(3), ...fillers(97)], true)
    const huge = computePathogenPinMap([...pathogens(3), ...fillers(997)], true)

    // radius = max(380, sqrt(nodeCount) * 100)
    expect(mid.pinMap.get('p0')!.y).toBeCloseTo(-1000)
    expect(huge.pinMap.get('p0')!.y).toBeCloseTo(-(Math.sqrt(1000) * 100))
    // More nodes always produce a wider ring.
    expect(Math.abs(huge.pinMap.get('p0')!.y)).toBeGreaterThan(
      Math.abs(mid.pinMap.get('p0')!.y),
    )
  })

  it('grows the two-pole offset with the square root of the node count', () => {
    const fillers = (count: number) =>
      Array.from({ length: count }, (_, index) => gene(`g${index}`))
    const sparse = computePathogenPinMap(pathogens(2), true)
    const huge = computePathogenPinMap([...pathogens(2), ...fillers(998)], true)

    // offset = max(380, sqrt(nodeCount) * 100)
    expect(sparse.pinMap.get('p0')!.x).toBeCloseTo(-380)
    expect(huge.pinMap.get('p0')!.x).toBeCloseTo(-(Math.sqrt(1000) * 100))
    expect(huge.pinMap.get('p1')!.x).toBeCloseTo(Math.sqrt(1000) * 100)
  })

  it('unpins everything and signals auto-unpin above six pathogens', () => {
    const result = computePathogenPinMap(pathogens(7), true)

    expect(result.pinMap.size).toBe(0)
    expect(result.isAutoUnpinned).toBe(true)
  })

  it('does not signal auto-unpin when pinning is disabled', () => {
    expect(computePathogenPinMap(pathogens(7), false).isAutoUnpinned).toBe(false)
  })
})
