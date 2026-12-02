import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getProtectedNodeIds,
  type ActiveQuery,
  DEFAULT_ACTIVE_QUERY,
  executeActiveQuery,
  getActiveViewTitle,
  PRESET_QUERIES,
} from '../queryPresets'
import { UNLIMITED_ROWS } from '../db/queryLimits'
import { DEFAULT_QUERY_FILTERS, type GraphData } from '../types/amr'

const queryMocks = vi.hoisted(() => ({
  searchSubgraph: vi.fn(),
  expandNodeNeighborhood: vi.fn(),
  getSuperbugHubs: vi.fn(),
}))

vi.mock('../db/queries', () => queryMocks)

const atlasQueryMocks = vi.hoisted(() => ({
  getFullHubSubgraph: vi.fn(),
}))

vi.mock('../db/atlasQueries', () => atlasQueryMocks)

const browseQueryMocks = vi.hoisted(() => ({
  getHubSubgraph: vi.fn(),
  getResistancePathway: vi.fn(),
}))

vi.mock('../db/browseQueries', () => browseQueryMocks)

const pathogenQueryMocks = vi.hoisted(() => ({
  getPathogenFocusSubgraph: vi.fn(),
}))

vi.mock('../db/pathogenQueries', () => pathogenQueryMocks)

describe('active explorer queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps the superbug hubs preset as the fallback landing query', async () => {
    expect(DEFAULT_ACTIVE_QUERY).toEqual({ type: 'preset', presetId: 'superbug-hubs' })
    await executeActiveQuery(DEFAULT_ACTIVE_QUERY, DEFAULT_QUERY_FILTERS)

    expect(queryMocks.getSuperbugHubs).toHaveBeenCalledWith(DEFAULT_QUERY_FILTERS)
    expect(PRESET_QUERIES.map((preset) => preset.label)).toEqual([
      'Superbug Hubs',
      'Carbapenem Resistance',
      'Efflux Pumps',
    ])
  })

  it('passes a search term and the current filters through unchanged', async () => {
    const filters = { ...DEFAULT_QUERY_FILTERS, priorityOnly: false, minPrevalence: 0 }
    await executeActiveQuery({ type: 'search', term: 'KPC-2' }, filters)

    expect(queryMocks.searchSubgraph).toHaveBeenCalledWith('KPC-2', filters)
  })

  it('routes the carbapenem preset to a replacing search query', async () => {
    await executeActiveQuery(
      { type: 'preset', presetId: 'carbapenem-resistance' },
      DEFAULT_QUERY_FILTERS,
    )

    expect(queryMocks.searchSubgraph).toHaveBeenCalledWith('carbapenem', DEFAULT_QUERY_FILTERS)
  })

  it('routes the efflux preset to the static mechanism expansion', async () => {
    const filters = { ...DEFAULT_QUERY_FILTERS, includeStrictVariants: true }
    await executeActiveQuery({ type: 'preset', presetId: 'efflux-pumps' }, filters)

    expect(queryMocks.expandNodeNeighborhood).toHaveBeenCalledWith(
      'mech_antibiotic_efflux',
      'Mechanism',
      filters,
    )
  })

  it('routes a Browse hub through its bounded subgraph query without changing the result', async () => {
    const expectedResult = {
      data: { nodes: [], rels: [] },
      truncated: true,
      elapsedMs: 4.2,
    }
    browseQueryMocks.getHubSubgraph.mockResolvedValue(expectedResult)
    const filters = { ...DEFAULT_QUERY_FILTERS, minPrevalence: 1 }
    const query = {
      type: 'browseHub',
      nodeId: 'mech_antibiotic_efflux',
      label: 'Mechanism',
      name: 'antibiotic efflux',
    } as const

    const result = await executeActiveQuery(query, filters)

    expect(browseQueryMocks.getHubSubgraph).toHaveBeenCalledExactlyOnceWith(
      query.nodeId,
      query.label,
      filters,
    )
    expect(result).toBe(expectedResult)
    expect(getActiveViewTitle(query)).toBe('Hub: antibiotic efflux')
    expect(atlasQueryMocks.getFullHubSubgraph).not.toHaveBeenCalled()
  })

  it('routes a pathway through the resistance query and preserves its result and title', async () => {
    const expectedResult = {
      data: { nodes: [], rels: [] },
      truncated: false,
      elapsedMs: 3.5,
      pathwayFound: false,
    }
    browseQueryMocks.getResistancePathway.mockResolvedValue(expectedResult)
    const filters = { ...DEFAULT_QUERY_FILTERS, minPrevalence: 5 }
    const query = {
      type: 'pathway',
      pathogenId: 'path_klebsiella_pneumoniae',
      drugClassId: 'drug_carbapenem',
      pathogenName: 'Klebsiella pneumoniae',
      drugClassName: 'carbapenem',
    } as const

    const result = await executeActiveQuery(query, filters)

    expect(browseQueryMocks.getResistancePathway).toHaveBeenCalledExactlyOnceWith(
      query.pathogenId,
      query.drugClassId,
      filters,
    )
    expect(result).toBe(expectedResult)
    expect(getActiveViewTitle(query)).toBe('Pathway: Klebsiella pneumoniae → carbapenem')
  })

  it('routes pathogen focus and comparison queries and titles them by count', async () => {
    const expectedResult = { data: { nodes: [], rels: [] }, truncated: false, elapsedMs: 1.5 }
    pathogenQueryMocks.getPathogenFocusSubgraph.mockResolvedValue(expectedResult)
    const filters = { ...DEFAULT_QUERY_FILTERS, minPrevalence: 2 }
    const one: Extract<ActiveQuery, { type: 'pathogens' }> = {
      type: 'pathogens',
      pathogenIds: ['path_klebsiella_pneumoniae'],
      pathogenNames: ['Klebsiella pneumoniae'],
    }
    const two: Extract<ActiveQuery, { type: 'pathogens' }> = {
      type: 'pathogens',
      pathogenIds: ['path_klebsiella_pneumoniae', 'path_escherichia_coli'],
      pathogenNames: ['Klebsiella pneumoniae', 'Escherichia coli'],
    }
    const four: Extract<ActiveQuery, { type: 'pathogens' }> = {
      type: 'pathogens',
      pathogenIds: ['a', 'b', 'c', 'd'],
      pathogenNames: ['A', 'B', 'C', 'D'],
    }

    const result = await executeActiveQuery(two, filters)

    expect(pathogenQueryMocks.getPathogenFocusSubgraph).toHaveBeenCalledExactlyOnceWith(
      two.pathogenIds,
      filters,
    )
    expect(result).toBe(expectedResult)
    expect(getActiveViewTitle(one)).toBe('Pathogen: Klebsiella pneumoniae')
    expect(getActiveViewTitle(two)).toBe('Compare: Klebsiella pneumoniae vs. Escherichia coli')
    expect(getActiveViewTitle(four)).toBe('Compare: 4 Pathogens')
    expect(queryMocks.searchSubgraph).not.toHaveBeenCalled()
    expect(atlasQueryMocks.getFullHubSubgraph).not.toHaveBeenCalled()
  })

  it('executes a hub query with the standard result shape and hub title', async () => {
    const data: GraphData = {
      nodes: [
        {
          id: 'path_klebsiella_pneumoniae',
          label: 'Pathogen',
          properties: { name: 'Klebsiella pneumoniae' },
        },
      ],
      rels: [],
    }
    atlasQueryMocks.getFullHubSubgraph.mockResolvedValue(data)
    const query = {
      type: 'hub',
      hubId: 'path_klebsiella_pneumoniae',
      hubName: 'Klebsiella pneumoniae',
      dimension: 'Pathogen',
    } as const

    const result = await executeActiveQuery(query, DEFAULT_QUERY_FILTERS)

    expect(atlasQueryMocks.getFullHubSubgraph).toHaveBeenCalledWith(
      query.hubId,
      query.dimension,
      DEFAULT_QUERY_FILTERS,
      100,
    )
    expect(result).toEqual({
      data,
      truncated: false,
      elapsedMs: expect.any(Number),
    })
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0)
    expect(getActiveViewTitle(query)).toBe('Hub: Klebsiella pneumoniae')
  })

  it('loads the full hub neighborhood for the Max tier', async () => {
    const data: GraphData = { nodes: [], rels: [] }
    atlasQueryMocks.getFullHubSubgraph.mockResolvedValue(data)
    const query = {
      type: 'hub',
      hubId: 'path_klebsiella_pneumoniae',
      hubName: 'Klebsiella pneumoniae',
      dimension: 'Pathogen',
    } as const
    const filters = { ...DEFAULT_QUERY_FILTERS, maxNodes: 'max' as const }

    await executeActiveQuery(query, filters)

    expect(atlasQueryMocks.getFullHubSubgraph).toHaveBeenCalledWith(
      query.hubId,
      query.dimension,
      filters,
      UNLIMITED_ROWS,
    )
  })
})

describe('getProtectedNodeIds', () => {
  it('protects hub subjects and the efflux mechanism only', () => {
    expect(getProtectedNodeIds(null)).toEqual([])
    expect(
      getProtectedNodeIds({ type: 'hub', hubId: 'drug_x', hubName: 'X', dimension: 'DrugClass' }),
    ).toEqual(['drug_x'])
    expect(
      getProtectedNodeIds({
        type: 'browseHub',
        nodeId: 'gene_a',
        label: 'Mechanism',
        name: 'A',
      }),
    ).toEqual(['gene_a'])
    expect(getProtectedNodeIds({ type: 'preset', presetId: 'efflux-pumps' })).toEqual([
      'mech_antibiotic_efflux',
    ])
    expect(getProtectedNodeIds({ type: 'preset', presetId: 'superbug-hubs' })).toEqual([])
    expect(getProtectedNodeIds({ type: 'search', term: 'kpc' })).toEqual([])
  })
})
