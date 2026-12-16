import { describe, expect, it } from 'vitest'
import { UNLIMITED_ROWS } from '../../db/queryLimits'
import { EXPLORER_QUERY_FILTERS } from '../../types/amr'
import { expansionRequestArguments } from '../expansionRequest'

describe('expansionRequestArguments', () => {
  it('omits the limit for the UNLIMITED_ROWS budget so expansions are uncapped', () => {
    expect(expansionRequestArguments('p1', EXPLORER_QUERY_FILTERS, UNLIMITED_ROWS)).toEqual({
      nodeId: 'p1',
      priorityOnly: false,
      minPrevalence: 0,
      includeStrictVariants: true,
    })
    expect(expansionRequestArguments('p1', EXPLORER_QUERY_FILTERS, UNLIMITED_ROWS)).not.toHaveProperty(
      'limit',
    )
  })

  it('sends a finite row budget as the numeric limit', () => {
    expect(expansionRequestArguments('p1', EXPLORER_QUERY_FILTERS, 125)).toEqual({
      nodeId: 'p1',
      priorityOnly: false,
      minPrevalence: 0,
      includeStrictVariants: true,
      limit: 125,
    })
  })

  it('forwards the expansion filter arguments it is given', () => {
    expect(
      expansionRequestArguments(
        'g1',
        { priorityOnly: true, minPrevalence: 0.25, includeStrictVariants: false, maxNodes: 100 },
        50,
      ),
    ).toEqual({
      nodeId: 'g1',
      priorityOnly: true,
      minPrevalence: 0.25,
      includeStrictVariants: false,
      limit: 50,
    })
  })
})
