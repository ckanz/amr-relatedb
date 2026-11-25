// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GraphStateApi } from '../../hooks/useGraphState'
import type { NodeExpansionApi } from '../../hooks/useNodeExpansion'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import type { InspectorLoaders, NodeDetails, PrevalenceBreakdown } from '../../types/inspector'
import { InspectorDrawer } from '../InspectorDrawer'
import { DEFAULT_BREAKDOWN_LIMIT } from '../inspectorHelpers'

const selectedNode = {
  id: 'gene-1',
  label: 'ResistanceGene',
  properties: { name: 'KPC-2' },
} as const

const details: NodeDetails = {
  node: {
    ...selectedNode,
    properties: {
      ...selectedNode.properties,
      aroAccession: 'ARO:3002312',
      geneFamily: 'KPC',
    },
  },
  neighborCounts: { HARBORS: 2 },
  harbors: { total: 3, matching: 2, plasmidBorne: 1 },
}

const emptyBreakdown: PrevalenceBreakdown = { rows: [], totalMatching: 0 }

function makeGraphState(): GraphStateApi {
  return {
    nodes: new Map([[selectedNode.id, selectedNode]]),
    relationships: new Map(),
    selectedNodeId: selectedNode.id,
    replace: vi.fn(),
    merge: vi.fn(),
    clear: vi.fn(),
    setSelectedNodeId: vi.fn(),
  }
}

function makeExpansion(): NodeExpansionApi {
  return {
    expand: vi.fn(),
    invalidate: vi.fn(),
    expandingIds: new Set(),
    error: null,
    truncationNotice: null,
    dismissError: vi.fn(),
    dismissTruncationNotice: vi.fn(),
  }
}

function renderDrawer(loaders: InspectorLoaders) {
  return render(
    <InspectorDrawer
      filters={DEFAULT_QUERY_FILTERS}
      graphState={makeGraphState()}
      expansion={makeExpansion()}
      loaders={loaders}
    />,
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve
  })
  return { promise, resolve }
}

afterEach(cleanup)

describe('InspectorDrawer loaders', () => {
  it('renders details returned by the injected loaders', async () => {
    const loaders: InspectorLoaders = {
      loadDetails: vi.fn().mockResolvedValue(details),
      loadBreakdown: vi.fn().mockResolvedValue(emptyBreakdown),
    }

    renderDrawer(loaders)

    expect(await screen.findByRole('link', { name: 'ARO:3002312' })).toBeDefined()
    expect(screen.getByText('Mobile resistance (plasmid-borne)')).toBeDefined()
    expect(loaders.loadDetails).toHaveBeenCalledWith(
      selectedNode.id,
      selectedNode.label,
      DEFAULT_QUERY_FILTERS,
    )
    expect(loaders.loadBreakdown).toHaveBeenCalledWith(
      selectedNode.id,
      selectedNode.label,
      DEFAULT_QUERY_FILTERS,
      DEFAULT_BREAKDOWN_LIMIT,
    )
  })

  it('shows the loading state while injected loaders are pending', async () => {
    const pendingDetails = deferred<NodeDetails>()
    const loaders: InspectorLoaders = {
      loadDetails: vi.fn(() => pendingDetails.promise),
      loadBreakdown: vi.fn().mockResolvedValue(emptyBreakdown),
    }

    renderDrawer(loaders)

    expect((await screen.findByRole('status')).textContent).toBe('Loading node details…')

    pendingDetails.resolve(details)
    expect(await screen.findByRole('link', { name: 'ARO:3002312' })).toBeDefined()
  })

  it('shows an error when an injected loader rejects', async () => {
    const loaders: InspectorLoaders = {
      loadDetails: vi.fn().mockRejectedValue(new Error('loader unavailable')),
      loadBreakdown: vi.fn().mockResolvedValue(emptyBreakdown),
    }

    renderDrawer(loaders)

    expect(
      await screen.findByText('Failed to load node details: loader unavailable'),
    ).toBeDefined()
  })
})
