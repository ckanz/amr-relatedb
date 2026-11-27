import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_QUERY_FILTERS, type MaxNodesOption, type QueryFilters } from '../../types/amr'
import { expandNodeNeighborhood, getSuperbugHubs, searchSubgraph } from '../queries'
import { UNLIMITED_ROWS } from '../queryLimits'

const runCypherMock = vi.hoisted(() => vi.fn())

vi.mock('../relateClient', () => ({
  runCypher: runCypherMock,
}))

function filters(maxNodes: MaxNodesOption): QueryFilters {
  return { ...DEFAULT_QUERY_FILTERS, maxNodes }
}

function lastQueryParams(): Record<string, unknown> {
  return runCypherMock.mock.calls.at(-1)?.[1] as Record<string, unknown>
}

beforeEach(() => {
  runCypherMock.mockReset().mockImplementation(async (cypher: string) => ({
    columns: [],
    rows: cypher.includes('RETURN p.id AS pathogenId') ? [{ pathogenId: 'path_1' }] : [],
    stats: {},
    error: null,
    elapsed_ms: 0,
  }))
})

describe.each([
  { maxNodes: 100, search: 40, expansion: 50, hubs: 80, rankingPool: 2000 },
  { maxNodes: 250, search: 100, expansion: 125, hubs: 200, rankingPool: 2000 },
  {
    maxNodes: 'max',
    search: UNLIMITED_ROWS,
    expansion: UNLIMITED_ROWS,
    hubs: UNLIMITED_ROWS,
    rankingPool: UNLIMITED_ROWS,
  },
] as const)(
  'query limits for the $maxNodes node tier',
  ({ maxNodes, search, expansion, hubs, rankingPool }) => {
    it('passes the search budget to Cypher', async () => {
      await searchSubgraph('KPC', filters(maxNodes))

      expect(lastQueryParams()).toEqual({
        priorityOnly: true,
        minPrevalence: 0.25,
        includeStrictVariants: false,
        term: 'KPC',
        limit: search,
        rankingPool,
      })
    })

    it('passes the expansion budget to Cypher', async () => {
      await expandNodeNeighborhood('gene_kpc', 'ResistanceGene', filters(maxNodes))

      expect(lastQueryParams()).toEqual({
        id: 'gene_kpc',
        priorityOnly: true,
        minPrevalence: 0.25,
        includeStrictVariants: false,
        limit: expansion,
      })
    })

    it('passes the hub pathway budget to Cypher', async () => {
      await getSuperbugHubs(filters(maxNodes))

      expect(runCypherMock).toHaveBeenCalledTimes(2)
      expect(lastQueryParams()).toEqual({
        priorityOnly: true,
        minPrevalence: 0.25,
        includeStrictVariants: false,
        pathogenId: 'path_1',
        limit: hubs,
      })
    })
  },
)

describe('explicit query limits', () => {
  it('override the tier table for all three queries', async () => {
    await searchSubgraph('KPC', filters(1000), 7)
    expect(lastQueryParams()).toMatchObject({ limit: 7 })

    await expandNodeNeighborhood('gene_kpc', 'ResistanceGene', filters(1000), 9)
    expect(lastQueryParams()).toMatchObject({ limit: 9 })

    await getSuperbugHubs(filters(1000), 11)
    expect(lastQueryParams()).toMatchObject({ limit: 11 })
  })
})
