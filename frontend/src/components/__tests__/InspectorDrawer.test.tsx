// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  deferred,
  makeDefaultFilters,
  makeExpansion,
  makeGraphState,
} from '../../test/componentTestUtils'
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
const FILTERS = makeDefaultFilters()

function renderDrawer(loaders: InspectorLoaders) {
  return render(
    <InspectorDrawer
      filters={FILTERS}
      graphState={makeGraphState([selectedNode], { selectedNodeId: selectedNode.id })}
      expansion={makeExpansion()}
      loaders={loaders}
    />,
  )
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
      FILTERS,
    )
    expect(loaders.loadBreakdown).toHaveBeenCalledWith(
      selectedNode.id,
      selectedNode.label,
      FILTERS,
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
