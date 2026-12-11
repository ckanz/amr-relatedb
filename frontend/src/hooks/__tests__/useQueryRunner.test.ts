// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtlasHubSummary } from '../../db/atlasQueries'
import { getDefaultLandingPathogen } from '../../db/pathogenQueries'
import { DEFAULT_ACTIVE_QUERY, executeActiveQuery, type ActiveQuery } from '../../queryPresets'
import { deferred, makeDefaultFilters, makeGraphState } from '../../test/componentTestUtils'
import { DEFAULT_QUERY_FILTERS, type GraphNode } from '../../types/amr'
import type { GraphQueryResult } from '../../types/graphQuery'
import { useLayoutController } from '../useExplorerState'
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
function makeNode(id: string, label: GraphNode['label']): GraphNode {
  return { id, label, properties: { name: id } }
}

/** Runs the query runner with the shell's layout controller, exposing the layout. */
function useRunner(options: Omit<Parameters<typeof useQueryRunner>[0], 'layout'>) {
  const layout = useLayoutController()
  return {
    ...useQueryRunner({ ...options, layout }),
    layoutMode: layout.mode,
    handleLayoutChange: layout.pin,
  }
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
      useRunner({ isReady: true, filters: FILTERS, graphState }),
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
    })

    act(() => result.current.recordQueryElapsed(4.25))
    expect(result.current.queryUi.elapsedMs).toBe(4.25)
  })

  it('does not run the superbug-hubs preset while the landing pathogen resolves', async () => {
    const landing = deferred<{ id: string; name: string } | null>()
    vi.mocked(getDefaultLandingPathogen).mockReturnValueOnce(landing.promise)
    const graphState = makeGraphState()
    const { result } = renderHook(() =>
      useRunner({ isReady: true, filters: FILTERS, graphState }),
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
    const first = renderHook(() => useRunner({ isReady: true, filters: FILTERS, graphState }))
    await waitFor(() =>
      expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(DEFAULT_ACTIVE_QUERY, FILTERS),
    )
    first.unmount()

    vi.mocked(executeActiveQuery).mockClear()
    vi.mocked(getDefaultLandingPathogen).mockRejectedValueOnce(new Error('no database'))
    renderHook(() => useRunner({ isReady: true, filters: FILTERS, graphState }))
    await waitFor(() =>
      expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(DEFAULT_ACTIVE_QUERY, FILTERS),
    )
  })

  it('keeps a query chosen before hydration instead of resolving the landing pathogen', async () => {
    const graphState = makeGraphState()
    const { result, rerender } = renderHook(
      ({ isReady }) => useRunner({ isReady, filters: FILTERS, graphState }),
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
      useRunner({ isReady: true, filters: FILTERS, graphState }),
    )

    await waitFor(() => expect(result.current.queryUi.error).toBe('query failed'))
    expect(result.current.queryUi).toMatchObject({ isQuerying: false, noResults: false })
    expect(graphState.replace).not.toHaveBeenCalled()

    act(() => result.current.dismissQueryError())
    expect(result.current.queryUi.error).toBeNull()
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
      ({ isReady }) => useRunner({ isReady, filters: FILTERS, graphState }),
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
      useRunner({ isReady: false, filters: FILTERS, graphState }),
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
      useRunner({ isReady: false, filters: FILTERS, graphState }),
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

  })
})
