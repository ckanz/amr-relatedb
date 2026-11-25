import { describe, expect, it } from 'vitest'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import { toQueryParams } from '../queryParams'

describe('toQueryParams', () => {
  it('maps only the filters used by Cypher queries', () => {
    expect(
      toQueryParams({
        ...DEFAULT_QUERY_FILTERS,
        priorityOnly: false,
        minPrevalence: 12.5,
        includeStrictVariants: true,
        maxNodes: 1000,
      }),
    ).toEqual({
      priorityOnly: false,
      minPrevalence: 12.5,
      includeStrictVariants: true,
    })
  })
})
