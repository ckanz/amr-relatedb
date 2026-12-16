// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GraphQueryResult } from '../../db/queries'
import type { GraphData, GraphNode, QueryFilters } from '../../types/amr'
import {
  deferred,
  makeDefaultFilters,
  makeGraphState,
} from '../../test/componentTestUtils'
import { truncationMessage, useNodeExpansion } from '../useNodeExpansion'

const pathogen: GraphNode = {
  id: 'pathogen-1',
  label: 'Pathogen',
  properties: { name: 'Klebsiella pneumoniae' },
}

const gene: GraphNode = {
  id: 'gene-1',
  label: 'ResistanceGene',
  properties: { name: 'KPC-2' },
}

const expandedData: GraphData = {
  nodes: [gene],
  rels: [
    {
      id: 'pathogen-1|HARBORS|gene-1',
      from: pathogen.id,
      to: gene.id,
      type: 'HARBORS',
      properties: { perfectPct: 100 },
    },
  ],
}

afterEach(cleanup)

describe('useNodeExpansion injected fetcher', () => {
  it('passes node, filters and tier-derived limit, then merges data and reports truncation', async () => {
    const filters: QueryFilters = makeDefaultFilters({ maxNodes: 250 })
    const queryResult: GraphQueryResult = { data: expandedData, truncated: true, elapsedMs: 12 }
    const fetchNeighborhood = vi.fn().mockResolvedValue(queryResult)
    const onQueryElapsed = vi.fn()
    const graphState = makeGraphState([pathogen], { selectedNodeId: pathogen.id })
    const merge = graphState.merge
    const { result } = renderHook(() =>
      useNodeExpansion(graphState, filters, onQueryElapsed, fetchNeighborhood),
    )

    act(() => result.current.expand(pathogen.id))

    await waitFor(() => expect(merge).toHaveBeenCalledWith(expandedData))
    expect(fetchNeighborhood).toHaveBeenCalledWith(pathogen.id, pathogen.label, filters, 125)
    expect(onQueryElapsed).toHaveBeenCalledWith(12)
    expect(result.current.truncationNotice).toBe(
      truncationMessage('Klebsiella pneumoniae', 125),
    )
    expect(result.current.truncationNotice).toContain('first 125 relationships')
    await waitFor(() => expect(result.current.expandingIds.size).toBe(0))
  })

  it('shows no truncation notice when the result reports truncated: false', async () => {
    const queryResult: GraphQueryResult = { data: expandedData, truncated: false, elapsedMs: 12 }
    const fetchNeighborhood = vi.fn().mockResolvedValue(queryResult)
    const graphState = makeGraphState([pathogen], { selectedNodeId: pathogen.id })
    const { result } = renderHook(() =>
      useNodeExpansion(
        graphState,
        makeDefaultFilters(),
        vi.fn(),
        fetchNeighborhood,
      ),
    )

    act(() => result.current.expand(pathogen.id))

    await waitFor(() => expect(graphState.merge).toHaveBeenCalledWith(expandedData))
    expect(result.current.truncationNotice).toBeNull()
    await waitFor(() => expect(result.current.expandingIds.size).toBe(0))
  })

  it('surfaces a rejected fetcher error without merging results', async () => {
    const fetchNeighborhood = vi.fn().mockRejectedValue(new Error('neighborhood unavailable'))
    const onQueryElapsed = vi.fn()
    const graphState = makeGraphState([pathogen], { selectedNodeId: pathogen.id })
    const merge = graphState.merge
    const { result } = renderHook(() =>
      useNodeExpansion(
        graphState,
        makeDefaultFilters(),
        onQueryElapsed,
        fetchNeighborhood,
      ),
    )

    act(() => result.current.expand(pathogen.id))

    await waitFor(() => expect(result.current.error).toBe('neighborhood unavailable'))
    expect(merge).not.toHaveBeenCalled()
    expect(onQueryElapsed).not.toHaveBeenCalled()
    await waitFor(() => expect(result.current.expandingIds.size).toBe(0))
  })

  it('ignores a result from before invalidation', async () => {
    const pendingResult = deferred<GraphQueryResult>()
    const fetchNeighborhood = vi.fn(() => pendingResult.promise)
    const onQueryElapsed = vi.fn()
    const graphState = makeGraphState([pathogen], { selectedNodeId: pathogen.id })
    const merge = graphState.merge
    const { result } = renderHook(() =>
      useNodeExpansion(
        graphState,
        makeDefaultFilters(),
        onQueryElapsed,
        fetchNeighborhood,
      ),
    )

    act(() => result.current.expand(pathogen.id))
    act(() => result.current.invalidate())
    await act(async () => {
      pendingResult.resolve({ data: expandedData, truncated: true, elapsedMs: 8 })
      await pendingResult.promise
    })

    await waitFor(() => expect(result.current.expandingIds.size).toBe(0))
    expect(merge).not.toHaveBeenCalled()
    expect(onQueryElapsed).not.toHaveBeenCalled()
    expect(result.current.truncationNotice).toBeNull()
    expect(result.current.error).toBeNull()
  })
})
