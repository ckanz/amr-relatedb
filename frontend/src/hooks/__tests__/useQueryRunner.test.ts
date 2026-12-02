// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtlasHubSummary } from '../../db/atlasQueries'
import type { PathwayQueryResult } from '../../db/browseQueries'
import { getDefaultLandingPathogen } from '../../db/pathogenQueries'
import { DEFAULT_ACTIVE_QUERY, executeActiveQuery, type ActiveQuery } from '../../queryPresets'
import { deferred, makeDefaultFilters, makeGraphState } from '../../test/componentTestUtils'
import { DEFAULT_QUERY_FILTERS, type GraphNode } from '../../types/amr'
import type { GraphQueryResult } from '../../types/graphQuery'
import { useQueryRunner } from '../useQueryRunner'

vi.mock('../../db/pathogenQueries', () => ({ getDefaultLandingPathogen: vi.fn() }))
vi.mock('../../queryPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queryPresets')>()),
  executeActiveQuery: vi.fn(),
}))

const FILTERS = makeDefaultFilters()
const EMPTY_RESULT: GraphQueryResult = {
  data: { nodes: [], rels: [] },
  truncated: false,
  elapsedMs: 1,
}
const LANDING: ActiveQuery = {
  type: 'pathogens',
  pathogenIds: ['path_klebsiella_pneumoniae'],
  pathogenNames: ['Klebsiella pneumoniae'],
}
const PATHWAY: ActiveQuery = {
  type: 'pathway',
  pathogenId: 'pathogen-1',
  drugClassId: 'drug-1',
  pathogenName: 'Pathogen One',
  drugClassName: 'Drug One',
}

function makeNode(id: string, label: GraphNode['label']): GraphNode {
  return { id, label, properties: { name: id } }
}

afterEach(cleanup)

beforeEach(() => {
  vi.mocked(executeActiveQuery).mockReset().mockResolvedValue(EMPTY_RESULT)
  vi.mocked(getDefaultLandingPathogen)
    .mockReset()
    .mockResolvedValue({ id: 'path_klebsiella_pneumoniae', name: 'Klebsiella pneumoniae' })
})

describe('useQueryRunner', () => {
  it('lands on a single focused pathogen and exposes results and elapsed timing', async () => {
    const request = deferred<GraphQueryResult>()
    vi.mocked(executeActiveQuery).mockReturnValueOnce(request.promise)
    const graphState = makeGraphState()
    const { result } = renderHook(() =>
      useQueryRunner({ isReady: true, filters: FILTERS, graphState }),
    )

    expect(result.current.viewMode).toBe('canvas')
    expect(result.current.layoutMode).toBe('forceDirected')
    expect(result.current.queryUi.isQuerying).toBe(true)
    await waitFor(() => expect(result.current.activeQuery).toEqual(LANDING))
    expect(getDefaultLandingPathogen).toHaveBeenCalledWith(DEFAULT_QUERY_FILTERS)
    expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(LANDING, FILTERS)

    const queryResult: GraphQueryResult = {
      data: { nodes: [makeNode('node-1', 'Pathogen')], rels: [] },
      truncated: false,
      elapsedMs: 12.5,
    }
    await act(async () => {
      request.resolve(queryResult)
      await request.promise
    })

    await waitFor(() => expect(result.current.queryUi.elapsedMs).toBe(12.5))
    expect(graphState.replace).toHaveBeenCalledWith(queryResult.data)
    expect(result.current.queryUi).toMatchObject({
      isQuerying: false,
      error: null,
      noResults: false,
      pathwayFound: null,
    })

    act(() => result.current.recordQueryElapsed(4.25))
    expect(result.current.queryUi.elapsedMs).toBe(4.25)
  })

  it('does not run the superbug-hubs preset while the landing pathogen resolves', async () => {
    const landing = deferred<{ id: string; name: string } | null>()
    vi.mocked(getDefaultLandingPathogen).mockReturnValueOnce(landing.promise)
    const graphState = makeGraphState()
    const { result } = renderHook(() =>
      useQueryRunner({ isReady: true, filters: FILTERS, graphState }),
    )

    expect(executeActiveQuery).not.toHaveBeenCalled()
    expect(result.current.queryUi.isQuerying).toBe(true)

    await act(async () => {
      landing.resolve({ id: 'path_klebsiella_pneumoniae', name: 'Klebsiella pneumoniae' })
      await landing.promise
    })

    await waitFor(() => expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(LANDING, FILTERS))
    expect(executeActiveQuery).not.toHaveBeenCalledWith(DEFAULT_ACTIVE_QUERY, FILTERS)
  })

  it('falls back to the preset hubs when no landing pathogen exists or resolution fails', async () => {
    vi.mocked(getDefaultLandingPathogen).mockResolvedValueOnce(null)
    const graphState = makeGraphState()
    const first = renderHook(() => useQueryRunner({ isReady: true, filters: FILTERS, graphState }))
    await waitFor(() =>
      expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(DEFAULT_ACTIVE_QUERY, FILTERS),
    )
    first.unmount()

    vi.mocked(executeActiveQuery).mockClear()
    vi.mocked(getDefaultLandingPathogen).mockRejectedValueOnce(new Error('no database'))
    renderHook(() => useQueryRunner({ isReady: true, filters: FILTERS, graphState }))
    await waitFor(() =>
      expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(DEFAULT_ACTIVE_QUERY, FILTERS),
    )
  })

  it('keeps a query chosen before hydration instead of resolving the landing pathogen', async () => {
    const graphState = makeGraphState()
    const { result, rerender } = renderHook(
      ({ isReady }) => useQueryRunner({ isReady, filters: FILTERS, graphState }),
      { initialProps: { isReady: false } },
    )

    act(() => result.current.handleQueryChange({ type: 'search', term: 'kpc' }))
    rerender({ isReady: true })

    await waitFor(() =>
      expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(
        { type: 'search', term: 'kpc' },
        FILTERS,
      ),
    )
    expect(getDefaultLandingPathogen).not.toHaveBeenCalled()
  })

  it('exposes query failures and dismisses them', async () => {
    vi.mocked(executeActiveQuery).mockRejectedValueOnce(new Error('query failed'))
    const graphState = makeGraphState()
    const { result } = renderHook(() =>
      useQueryRunner({ isReady: true, filters: FILTERS, graphState }),
    )

    await waitFor(() => expect(result.current.queryUi.error).toBe('query failed'))
    expect(result.current.queryUi).toMatchObject({ isQuerying: false, noResults: false })
    expect(graphState.replace).not.toHaveBeenCalled()

    act(() => result.current.dismissQueryError())
    expect(result.current.queryUi.error).toBeNull()
  })

  it('tracks pathway results and summaries across filter-driven reruns', async () => {
    const nodes = [
      makeNode('gene-1', 'ResistanceGene'),
      makeNode('gene-2', 'ResistanceGene'),
      makeNode('mechanism-1', 'Mechanism'),
    ]
    const foundResult: PathwayQueryResult = {
      data: { nodes, rels: [] },
      truncated: false,
      elapsedMs: 8,
      pathwayFound: true,
    }
    vi.mocked(executeActiveQuery)
      .mockResolvedValueOnce(foundResult)
      .mockResolvedValueOnce({ ...foundResult, pathwayFound: false })
    const graphState = makeGraphState(nodes)
    const { result, rerender } = renderHook(
      ({ isReady, filters }) => useQueryRunner({ isReady, filters, graphState }),
      { initialProps: { isReady: false, filters: FILTERS } },
    )

    expect(executeActiveQuery).not.toHaveBeenCalled()
    act(() => result.current.handleQueryChange(PATHWAY))
    expect(result.current.layoutMode).toBe('hierarchical')

    rerender({ isReady: true, filters: FILTERS })
    await waitFor(() => expect(result.current.queryUi.pathwayFound).toBe(true))
    expect(result.current.pathwaySummary).toEqual({ resistanceGenes: 2, mechanisms: 1 })

    const nextFilters = { ...FILTERS, priorityOnly: false }
    rerender({ isReady: true, filters: nextFilters })
    await waitFor(() => expect(result.current.queryUi.pathwayFound).toBe(false))
    expect(result.current.pathwaySummary).toBeNull()
    expect(executeActiveQuery).toHaveBeenCalledTimes(2)
    expect(vi.mocked(executeActiveQuery).mock.calls.at(-1)).toEqual([PATHWAY, nextFilters])
  })

  it('selects an Atlas hub, returns to canvas, and selects the hub node in results', async () => {
    const hub: AtlasHubSummary = {
      id: 'hub-1',
      name: 'Hub One',
      label: 'Pathogen',
      isPriority: true,
      geneCount: 2,
      plasmidBorneCount: 1,
      plasmidSharePct: 50,
    }
    const hubResult: GraphQueryResult = {
      data: { nodes: [makeNode(hub.id, 'Pathogen')], rels: [] },
      truncated: false,
      elapsedMs: 7,
    }
    vi.mocked(executeActiveQuery).mockResolvedValueOnce(hubResult)
    const graphState = makeGraphState()
    const { result, rerender } = renderHook(
      ({ isReady }) => useQueryRunner({ isReady, filters: FILTERS, graphState }),
      { initialProps: { isReady: false } },
    )

    act(() => result.current.setViewMode('atlas'))
    act(() => result.current.handleSelectHub(hub))

    expect(result.current.activeQuery).toEqual({
      type: 'hub',
      hubId: hub.id,
      hubName: hub.name,
      dimension: hub.label,
    })
    expect(result.current.viewMode).toBe('canvas')

    rerender({ isReady: true })
    await waitFor(() => expect(result.current.queryUi.elapsedMs).toBe(7))
    expect(graphState.setSelectedNodeId).toHaveBeenCalledWith(hub.id)
  })

  it('defaults pathogen queries to force-directed until the layout is pinned', () => {
    const graphState = makeGraphState()
    const { result } = renderHook(() =>
      useQueryRunner({ isReady: false, filters: FILTERS, graphState }),
    )
    const browseHub: ActiveQuery = {
      type: 'browseHub',
      nodeId: 'hub-1',
      label: 'Pathogen',
      name: 'Hub One',
    }

    act(() => result.current.handleQueryChange(browseHub))
    expect(result.current.layoutMode).toBe('circular')
    act(() => result.current.handleQueryChange(LANDING))
    expect(result.current.layoutMode).toBe('forceDirected')

    act(() => result.current.handleLayoutChange('circular'))
    act(() => result.current.handleQueryChange(LANDING))
    expect(result.current.layoutMode).toBe('circular')
  })

  it('uses circular browse layouts until the layout is pinned', () => {
    const graphState = makeGraphState()
    const { result } = renderHook(() =>
      useQueryRunner({ isReady: false, filters: FILTERS, graphState }),
    )
    const browseHub: ActiveQuery = {
      type: 'browseHub',
      nodeId: 'hub-1',
      label: 'Pathogen',
      name: 'Hub One',
    }

    act(() => result.current.handleQueryChange(browseHub))
    expect(result.current.layoutMode).toBe('circular')

    act(() => result.current.handleLayoutChange('forceDirected'))
    act(() => result.current.handleQueryChange({ ...browseHub, nodeId: 'hub-2' }))
    expect(result.current.layoutMode).toBe('forceDirected')

    act(() => result.current.handleQueryChange(PATHWAY))
    expect(result.current.layoutMode).toBe('hierarchical')
  })
})
