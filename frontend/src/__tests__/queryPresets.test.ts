import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getFocusSummary,
  getProtectedNodeIds,
  type ActiveQuery,
  DEFAULT_ACTIVE_QUERY,
  executeActiveQuery,
  getActiveViewTitle,
  PRESET_QUERIES,
} from '../queryPresets'
import { DEFAULT_QUERY_FILTERS } from '../types/amr'

const queryMocks = vi.hoisted(() => ({
  searchSubgraph: vi.fn(),
  getSuperbugHubs: vi.fn(),
}))

vi.mock('../db/queries', () => queryMocks)

const pathogenQueryMocks = vi.hoisted(() => ({
  getPathogenFocusSubgraph: vi.fn(),
}))

vi.mock('../db/pathogenQueries', () => pathogenQueryMocks)

const drugClassQueryMocks = vi.hoisted(() => ({
  getDrugClassFocusSubgraph: vi.fn(),
}))

vi.mock('../db/drugClassQueries', () => drugClassQueryMocks)

describe('active explorer queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps the superbug hubs preset as the fallback landing query', async () => {
    expect(DEFAULT_ACTIVE_QUERY).toEqual({ type: 'preset', presetId: 'superbug-hubs' })
    await executeActiveQuery(DEFAULT_ACTIVE_QUERY, DEFAULT_QUERY_FILTERS)

    expect(queryMocks.getSuperbugHubs).toHaveBeenCalledWith(DEFAULT_QUERY_FILTERS)
    expect(getActiveViewTitle(DEFAULT_ACTIVE_QUERY)).toBe('Superbug Hubs')
    expect(PRESET_QUERIES.map((preset) => preset.label)).toEqual(['Superbug Hubs'])
  })

  it('passes a search term and the current filters through unchanged', async () => {
    const filters = { ...DEFAULT_QUERY_FILTERS, priorityOnly: false, minPrevalence: 0 }
    const query = { type: 'search', term: 'KPC-2' } as const
    await executeActiveQuery(query, filters)

    expect(queryMocks.searchSubgraph).toHaveBeenCalledWith('KPC-2', filters)
    expect(getActiveViewTitle(query)).toBe('Search: KPC-2')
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
  })

  it('routes antibiotic focus and comparison queries and titles them by count', async () => {
    const expectedResult = { data: { nodes: [], rels: [] }, truncated: false, elapsedMs: 2.5 }
    drugClassQueryMocks.getDrugClassFocusSubgraph.mockResolvedValue(expectedResult)
    const filters = { ...DEFAULT_QUERY_FILTERS, minPrevalence: 1 }
    const one: Extract<ActiveQuery, { type: 'drugClasses' }> = {
      type: 'drugClasses',
      drugClassIds: ['drug_carbapenem'],
      drugClassNames: ['carbapenem'],
    }
    const two: Extract<ActiveQuery, { type: 'drugClasses' }> = {
      type: 'drugClasses',
      drugClassIds: ['drug_carbapenem', 'drug_monobactam'],
      drugClassNames: ['carbapenem', 'monobactam'],
    }
    const three: Extract<ActiveQuery, { type: 'drugClasses' }> = {
      type: 'drugClasses',
      drugClassIds: ['a', 'b', 'c'],
      drugClassNames: ['A', 'B', 'C'],
    }

    const result = await executeActiveQuery(two, filters)

    expect(drugClassQueryMocks.getDrugClassFocusSubgraph).toHaveBeenCalledExactlyOnceWith(
      two.drugClassIds,
      filters,
    )
    expect(result).toBe(expectedResult)
    expect(getActiveViewTitle(one)).toBe('Antibiotic: carbapenem')
    expect(getActiveViewTitle(two)).toBe('Compare: carbapenem vs. monobactam')
    expect(getActiveViewTitle(three)).toBe('Compare: 3 Antibiotics')
  })
})

describe('getProtectedNodeIds', () => {
  it('protects focused or compared pathogens and antibiotics', () => {
    expect(getProtectedNodeIds(null)).toEqual([])
    expect(
      getProtectedNodeIds({
        type: 'pathogens',
        pathogenIds: ['path_a', 'path_b'],
        pathogenNames: ['A', 'B'],
      }),
    ).toEqual(['path_a', 'path_b'])
    expect(
      getProtectedNodeIds({
        type: 'drugClasses',
        drugClassIds: ['drug_a', 'drug_b'],
        drugClassNames: ['A', 'B'],
      }),
    ).toEqual(['drug_a', 'drug_b'])
    expect(getProtectedNodeIds({ type: 'preset', presetId: 'superbug-hubs' })).toEqual([])
    expect(getProtectedNodeIds({ type: 'search', term: 'kpc' })).toEqual([])
  })
})

describe('getFocusSummary', () => {
  it('summarises focused or compared pathogens and antibiotics', () => {
    const pathogens = (...ids: string[]): ActiveQuery => ({
      type: 'pathogens',
      pathogenIds: ids,
      pathogenNames: ids,
    })
    const antibiotics = (...ids: string[]): ActiveQuery => ({
      type: 'drugClasses',
      drugClassIds: ids,
      drugClassNames: ids,
    })

    expect(getFocusSummary(pathogens('a'))).toBe('Focused on 1 pathogen')
    expect(getFocusSummary(pathogens('a', 'b', 'c'))).toBe('Comparing 3 pathogens')
    expect(getFocusSummary(antibiotics('a'))).toBe('Focused on 1 antibiotic')
    expect(getFocusSummary(antibiotics('a', 'b'))).toBe('Comparing 2 antibiotics')
    expect(getFocusSummary(pathogens())).toBeNull()
  })

  it('returns no summary for searches, presets, or no query', () => {
    expect(getFocusSummary(null)).toBeNull()
    expect(getFocusSummary({ type: 'search', term: 'kpc' })).toBeNull()
    expect(getFocusSummary({ type: 'preset', presetId: 'superbug-hubs' })).toBeNull()
  })
})
