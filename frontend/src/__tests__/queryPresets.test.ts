import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_ACTIVE_QUERY,
  executeActiveQuery,
  PRESET_QUERIES,
} from '../queryPresets'
import { DEFAULT_QUERY_FILTERS } from '../types/amr'

const queryMocks = vi.hoisted(() => ({
  searchSubgraph: vi.fn(),
  expandNodeNeighborhood: vi.fn(),
  getSuperbugHubs: vi.fn(),
}))

vi.mock('../db/queries', () => queryMocks)

describe('active explorer queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('defaults to the superbug hubs preset', async () => {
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

    expect(queryMocks.searchSubgraph).toHaveBeenCalledWith(
      'carbapenem',
      DEFAULT_QUERY_FILTERS,
    )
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
})
