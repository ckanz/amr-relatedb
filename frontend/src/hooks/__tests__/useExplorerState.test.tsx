// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  EXPLORER_QUERY_FILTERS,
  type GraphNode,
  type NodeLabel,
} from '../../types/amr'
import type { GraphQueryResult } from '../../types/graphQuery'
import { nextLayout, useExplorerState, type ExplorerDataSource } from '../useExplorerState'

afterEach(cleanup)

function makeNode(id: string, label: NodeLabel = 'Pathogen'): GraphNode {
  return { id, label, properties: { name: id } }
}

function makeResult(id: string, label: NodeLabel = 'Pathogen'): GraphQueryResult {
  return { data: { nodes: [makeNode(id, label)], rels: [] }, truncated: false, elapsedMs: 1 }
}

function makeDataSource(
  overrides: Partial<ExplorerDataSource> = {},
): ExplorerDataSource {
  return {
    fetchNeighborhood: vi.fn().mockResolvedValue({
      data: { nodes: [], rels: [] },
      truncated: false,
      elapsedMs: 1,
    }),
    loaders: {
      loadDetails: vi.fn(),
      loadBreakdown: vi.fn(),
    },
    ...overrides,
  }
}

describe('nextLayout', () => {
  it('applies the suggested layout while the user has not picked one', () => {
    expect(
      nextLayout({ current: 'forceDirected', userPinned: false, suggested: 'circular' }),
    ).toBe('circular')
  })

  it('keeps a user-picked layout across later results', () => {
    expect(
      nextLayout({ current: 'circular', userPinned: true, suggested: 'forceDirected' }),
    ).toBe('circular')
  })

  it('keeps the current layout when no suggestion applies', () => {
    expect(nextLayout({ current: 'circular', userPinned: false, suggested: null })).toBe('circular')
    expect(nextLayout({ current: 'circular', userPinned: false })).toBe('circular')
  })

  it('has no query-type special cases: any suggestion is applied the same way', () => {
    for (const suggested of ['forceDirected', 'hierarchical', 'circular'] as const) {
      expect(nextLayout({ current: 'circular', userPinned: false, suggested })).toBe(suggested)
      expect(nextLayout({ current: suggested, userPinned: true, suggested })).toBe(suggested)
    }
  })
})

describe('useExplorerState', () => {
  it('always uses the explorer filters and exposes the data-source loaders', () => {
    const loaders = makeDataSource().loaders
    const { result } = renderHook(() =>
      useExplorerState({ dataSource: makeDataSource({ loaders }) }),
    )

    expect(result.current.filters).toBe(EXPLORER_QUERY_FILTERS)
    expect(result.current.loaders).toBe(loaders)
  })

  it('applies a result: replaces the graph, suggested layout, and protected nodes', async () => {
    const { result } = renderHook(() => useExplorerState({ dataSource: makeDataSource() }))

    await act(async () => {
      result.current.applyResult({
        graph: makeResult('node-1').data,
        suggestedLayout: 'circular',
        protectedNodeIds: ['node-1'],
      })
    })

    expect(result.current.graphState.nodes.get('node-1')).toBeDefined()
    expect(result.current.layoutMode).toBe('circular')
    expect(result.current.protectedNodeIds).toEqual(new Set(['node-1']))
  })

  it('keeps a user-picked layout across results with different suggestions', async () => {
    const { result } = renderHook(() => useExplorerState({ dataSource: makeDataSource() }))

    act(() => result.current.handleLayoutChange('hierarchical'))
    await act(async () => {
      result.current.applyResult({ graph: makeResult('node-1').data, suggestedLayout: 'circular' })
    })
    expect(result.current.layoutMode).toBe('hierarchical')

    // Later results keep the pinned layout even without a suggestion.
    await act(async () => {
      result.current.applyResult({ graph: makeResult('node-2').data })
    })
    expect(result.current.layoutMode).toBe('hierarchical')
  })

  it('keeps display options across results and merges only explicit hints', async () => {
    const { result } = renderHook(() => useExplorerState({ dataSource: makeDataSource() }))

    act(() => result.current.setDisplayOptions({ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, showMechanisms: true }))

    await act(async () => {
      result.current.applyResult({ graph: makeResult('node-1').data })
    })
    expect(result.current.displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
    })

    await act(async () => {
      result.current.applyResult({
        graph: makeResult('node-2').data,
        displayOptionsHint: { showUsesMechanism: true },
      })
    })
    // The hint merges on top; un-hinted options stay as the user set them.
    expect(result.current.displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
      showUsesMechanism: true,
    })
  })

  it('forwards expansions to the data source with the explorer filters', async () => {
    const fetchNeighborhood = vi.fn().mockResolvedValue({
      data: { nodes: [], rels: [] },
      truncated: false,
      elapsedMs: 3,
    })
    const onQueryElapsed = vi.fn()
    const { result } = renderHook(() =>
      useExplorerState({
        dataSource: makeDataSource({ fetchNeighborhood }),
        onQueryElapsed,
      }),
    )

    await act(async () => {
      result.current.applyResult({ graph: makeResult('gene-1', 'ResistanceGene').data })
    })
    await act(async () => {
      result.current.expansion.expand('gene-1')
    })

    expect(fetchNeighborhood).toHaveBeenCalledWith(
      'gene-1',
      'ResistanceGene',
      EXPLORER_QUERY_FILTERS,
      expect.any(Number),
    )
    await waitFor(() => expect(onQueryElapsed).toHaveBeenCalledWith(3))
  })

  it('reports layout suggestions through the controller without pinning them', async () => {
    const { result } = renderHook(() => useExplorerState({ dataSource: makeDataSource() }))

    act(() => result.current.layoutController.applySuggested('circular'))
    expect(result.current.layoutMode).toBe('circular')

    act(() => result.current.layoutController.pin('hierarchical'))
    act(() => result.current.layoutController.applySuggested('forceDirected'))
    expect(result.current.layoutMode).toBe('hierarchical')
  })

  it('reports expansion failures through the expansion API', async () => {
    const fetchNeighborhood = vi.fn().mockRejectedValue(new Error('expansion failed'))
    const { result } = renderHook(() =>
      useExplorerState({ dataSource: makeDataSource({ fetchNeighborhood }) }),
    )

    await act(async () => {
      result.current.applyResult({ graph: makeResult('node-1').data })
    })
    await act(async () => {
      result.current.expansion.expand('node-1')
    })

    await waitFor(() => expect(result.current.expansion.error).toBe('expansion failed'))
  })

  it('tolerates a data source without elapsed reporting', async () => {
    const fetchNeighborhood = vi.fn().mockResolvedValue(makeResult('node-2'))
    const { result } = renderHook(() =>
      useExplorerState({ dataSource: makeDataSource({ fetchNeighborhood }) }),
    )

    await act(async () => {
      result.current.applyResult({ graph: makeResult('node-1').data })
    })
    await act(async () => {
      result.current.expansion.expand('node-1')
    })

    await waitFor(() => expect(result.current.graphState.nodes.has('node-2')).toBe(true))
  })
})
