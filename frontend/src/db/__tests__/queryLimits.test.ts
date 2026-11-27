import { describe, expect, it } from 'vitest'
import type { MaxNodesOption } from '../../types/amr'
import { queryLimits, UNLIMITED_ROWS } from '../queryLimits'

describe('queryLimits', () => {
  it.each([
    [100, { search: 40, expansion: 50, hubs: 80, pathway: 50 }],
    [250, { search: 100, expansion: 125, hubs: 200, pathway: 125 }],
    [500, { search: 200, expansion: 250, hubs: 400, pathway: 250 }],
    [1000, { search: 400, expansion: 500, hubs: 800, pathway: 500 }],
    [
      'max',
      {
        search: UNLIMITED_ROWS,
        expansion: UNLIMITED_ROWS,
        hubs: UNLIMITED_ROWS,
        pathway: UNLIMITED_ROWS,
      },
    ],
  ] as const)('returns the query budgets for the $maxNodes node tier', (maxNodes, expected) => {
    expect(queryLimits(maxNodes)).toEqual(expected)
  })

  it('throws RangeError for a value outside the supported tiers', () => {
    expect(() => queryLimits(101 as MaxNodesOption)).toThrow(RangeError)
  })
})
