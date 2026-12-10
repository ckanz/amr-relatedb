// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { relateInspectorLoaders } from '../../db/inspectorLoaders'
import { getDefaultLandingPathogen } from '../../db/pathogenQueries'
import type { AtlasHubSummary } from '../../db/atlasQueries'
import { executeActiveQuery, getProtectedNodeIds, type ActiveQuery } from '../../queryPresets'
import type { GraphWorkspaceProps } from '../../components/GraphWorkspace'
import { useExplorerState, type ExplorerDataSource } from '../../hooks/useExplorerState'
import { useQueryRunner } from '../../hooks/useQueryRunner'
import ExplorerCanvas from '../../components/ExplorerCanvas'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  EXPLORER_QUERY_FILTERS,
  type GraphData,
  type GraphNode,
  type NodeLabel,
} from '../../types/amr'
import type { GraphQueryResult } from '../../types/graphQuery'

const mocks = vi.hoisted(() => ({
  graphWorkspaceProps: [] as GraphWorkspaceProps[],
}))

vi.mock('../../hooks/useHydration', () => ({
  useHydration: () => ({
    status: 'ready',
    progress: { stage: 'ready', pct: 100 },
    error: null,
    startHydration: vi.fn(),
  }),
}))

vi.mock('../../db/pathogenQueries', () => ({
  getDefaultLandingPathogen: vi.fn(),
}))

vi.mock('../../queryPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queryPresets')>()),
  executeActiveQuery: vi.fn(),
}))

vi.mock('@relate/relate-wasm', () => ({
  default: vi.fn(async () => undefined),
  RelateDb: class MockRelateDb {},
}))
vi.mock('@relate/relate-wasm/relate_bg.wasm?url', () => ({ default: 'relate.wasm' }))
vi.mock('@relate/relate-wasm/trap.js', () => ({ isWasmTrap: () => false }))

// Stand-ins that expose the query triggers the real bars provide, so the test can
// drive every query kind through App itself.
vi.mock('../../components/TopNavBar', () => ({
  default: ({ onQueryChange }: { onQueryChange: (query: ActiveQuery) => void }) => (
    <button type="button" onClick={() => onQueryChange({ type: 'search', term: 'kpc' })}>
      load search view
    </button>
  ),
}))

vi.mock('../../components/ExplorerSidebar', () => ({
  default: ({ onQueryChange }: { onQueryChange: (query: ActiveQuery) => void }) => (
    <div>
      <button
        type="button"
        onClick={() =>
          onQueryChange({
            type: 'pathogens',
            pathogenIds: ['path-a', 'path-b'],
            pathogenNames: ['A', 'B'],
          })
        }
      >
        load pathogen compare
      </button>
      <button
        type="button"
        onClick={() => onQueryChange({ type: 'preset', presetId: 'superbug-hubs' })}
      >
        load quick view
      </button>
      <button
        type="button"
        onClick={() => onQueryChange({ type: 'preset', presetId: 'efflux-pumps' })}
      >
        load efflux pumps
      </button>
      <button
        type="button"
        onClick={() =>
          onQueryChange({
            type: 'browseHub',
            nodeId: 'browse-hub-1',
            label: 'Pathogen',
            name: 'Hub',
          })
        }
      >
        load browse hub
      </button>
    </div>
  ),
}))

// Records every GraphWorkspace render so assertions can compare exact props, and
// exposes canvas controls (layout pick, layer toggle) as test triggers.
vi.mock('../../components/GraphWorkspace', () => ({
  default: (props: GraphWorkspaceProps) => {
    mocks.graphWorkspaceProps.push(props)
    return (
      <div data-testid="graph-workspace">
        <button type="button" onClick={() => props.onLayoutChange('circular')}>
          pin circular
        </button>
        <button
          type="button"
          onClick={() =>
            props.onDisplayOptionsChange({ ...props.displayOptions, showMechanisms: true })
          }
        >
          toggle mechanisms
        </button>
      </div>
    )
  },
}))

const LANDING = { id: 'path-landing', name: 'Landing pathogen' }

function makeNode(id: string, label: NodeLabel = 'Pathogen'): GraphNode {
  return { id, label, properties: { name: id } }
}

function graphOf(...nodes: GraphNode[]): GraphData {
  return { nodes, rels: [] }
}

function resultOf(graph: GraphData): GraphQueryResult {
  return { data: graph, truncated: false, elapsedMs: 1 }
}

/** Landing query graph: the shell starts on a single focused pathogen. */
const LANDING_RESULT = resultOf(graphOf(makeNode(LANDING.id)))

beforeEach(() => {
  mocks.graphWorkspaceProps.length = 0
  vi.mocked(executeActiveQuery).mockReset().mockResolvedValue(LANDING_RESULT)
  vi.mocked(getDefaultLandingPathogen).mockReset().mockResolvedValue(LANDING)
})

afterEach(cleanup)

function latestProps(): GraphWorkspaceProps {
  const props = mocks.graphWorkspaceProps.at(-1)
  if (props === undefined) {
    throw new Error('GraphWorkspace was not rendered')
  }
  return props
}

/** Waits until the shell renders a graph holding exactly these node IDs. */
async function expectNodes(...ids: string[]): Promise<void> {
  await waitFor(() => expect([...latestProps().graphState.nodes.keys()].sort()).toEqual([...ids].sort()))
}

async function clickButton(name: string): Promise<void> {
  await userEvent.setup().click(screen.getByRole('button', { name }))
}

describe('App Canvas tab GraphWorkspace props', () => {
  it('keeps the shell-owned props for pathogen compare queries', async () => {
    vi.mocked(executeActiveQuery).mockImplementation(async (query: ActiveQuery) =>
      query.type === 'pathogens'
        ? resultOf(graphOf(...query.pathogenIds.map((id) => makeNode(id))))
        : LANDING_RESULT,
    )
    render(<App />)
    await expectNodes(LANDING.id)

    await clickButton('load pathogen compare')
    await expectNodes('path-a', 'path-b')

    expect(latestProps().filters).toBe(EXPLORER_QUERY_FILTERS)
    expect(latestProps().isReady).toBe(true)
    expect(latestProps().layout).toBe('forceDirected')
    expect(latestProps().displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    // The compared pathogens are protected, matching the widget's server hint.
    expect(latestProps().protectedNodeIds).toEqual(['path-a', 'path-b'])
    expect(latestProps().loaders).toBe(relateInspectorLoaders)
  })

  it('keeps the shell-owned props for preset and quick-view queries', async () => {
    vi.mocked(executeActiveQuery).mockImplementation(async (query: ActiveQuery) => {
      if (query.type !== 'preset') {
        return LANDING_RESULT
      }
      return query.presetId === 'efflux-pumps'
        ? resultOf(graphOf(makeNode('mech_antibiotic_efflux', 'Mechanism')))
        : resultOf(graphOf(makeNode('hub-gene-1', 'ResistanceGene')))
    })
    render(<App />)
    await expectNodes(LANDING.id)

    await clickButton('load quick view')
    await expectNodes('hub-gene-1')
    expect(latestProps().layout).toBe('forceDirected')
    expect(latestProps().protectedNodeIds).toEqual([])

    await clickButton('load efflux pumps')
    await expectNodes('mech_antibiotic_efflux')
    expect(latestProps().layout).toBe('forceDirected')
    expect(latestProps().protectedNodeIds).toEqual(['mech_antibiotic_efflux'])
  })

  it('keeps the shell-owned props for search queries', async () => {
    vi.mocked(executeActiveQuery).mockImplementation(async (query: ActiveQuery) =>
      query.type === 'search'
        ? resultOf(graphOf(makeNode('kpc-gene-1', 'ResistanceGene')))
        : LANDING_RESULT,
    )
    render(<App />)
    await expectNodes(LANDING.id)

    await clickButton('load search view')
    await expectNodes('kpc-gene-1')

    expect(latestProps().layout).toBe('forceDirected')
    expect(latestProps().displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    expect(latestProps().protectedNodeIds).toEqual([])
  })

  it('keeps the shell-owned props for browse-hub queries, including the circular layout rule', async () => {
    vi.mocked(executeActiveQuery).mockImplementation(async (query: ActiveQuery) =>
      query.type === 'browseHub'
        ? resultOf(graphOf(makeNode(query.nodeId), makeNode('gene-1', 'ResistanceGene')))
        : LANDING_RESULT,
    )
    render(<App />)
    await expectNodes(LANDING.id)

    await clickButton('load browse hub')
    await expectNodes('browse-hub-1', 'gene-1')

    expect(latestProps().layout).toBe('circular')
    expect(latestProps().protectedNodeIds).toEqual(['browse-hub-1'])
  })

  it('persists user layout picks and layer toggles across queries', async () => {
    vi.mocked(executeActiveQuery).mockImplementation(async (query: ActiveQuery) =>
      query.type === 'pathogens'
        ? resultOf(graphOf(...query.pathogenIds.map((id) => makeNode(id))))
        : LANDING_RESULT,
    )
    render(<App />)
    await expectNodes(LANDING.id)

    // User picks a layout through the canvas controls; the pick must stick.
    await clickButton('pin circular')
    await clickButton('load pathogen compare')
    await expectNodes('path-a', 'path-b')
    expect(latestProps().layout).toBe('circular')

    // User toggles a layer; the choice must survive the next query.
    await clickButton('toggle mechanisms')
    await waitFor(() =>
      expect(latestProps().displayOptions).toEqual({
        ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
        showMechanisms: true,
      }),
    )

    await clickButton('load search view')
    await waitFor(() => expect(executeActiveQuery).toHaveBeenCalledTimes(3))
    await expectNodes(LANDING.id)
    expect(latestProps().layout).toBe('circular')
    expect(latestProps().displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
    })
  })
})

describe('flag-hidden Atlas hub selection through the shell', () => {
  /** Mirrors App's composition so the unreachable Atlas handoff can still be exercised. */
  function ShellHarness() {
    const explorer = useExplorerState({
      dataSource: {
        fetchNeighborhood: vi.fn(),
        loaders: relateInspectorLoaders,
      } satisfies ExplorerDataSource,
    })
    const queryRunner = useQueryRunner({
      isReady: true,
      filters: explorer.filters,
      graphState: explorer.graphState,
      layout: explorer.layoutController,
    })
    const protectedNodeIds = useMemo(
      () => getProtectedNodeIds(queryRunner.activeQuery),
      [queryRunner.activeQuery],
    )
    const hub: AtlasHubSummary = {
      id: 'atlas-hub-1',
      name: 'Atlas Hub',
      label: 'Pathogen',
      isPriority: true,
      geneCount: 2,
      plasmidBorneCount: 1,
      plasmidSharePct: 50,
    }

    return (
      <div>
        <button type="button" onClick={() => queryRunner.handleSelectHub(hub)}>
          select atlas hub
        </button>
        <ExplorerCanvas explorer={explorer} isReady protectedNodeIds={protectedNodeIds} />
      </div>
    )
  }

  it('keeps the shell-owned props for hub queries selected from Atlas', async () => {
    vi.mocked(executeActiveQuery).mockImplementation(async (query: ActiveQuery) =>
      query.type === 'hub' ? resultOf(graphOf(makeNode(query.hubId))) : LANDING_RESULT,
    )
    render(<ShellHarness />)
    await waitFor(() => expect(mocks.graphWorkspaceProps.length).toBeGreaterThan(0))

    await clickButton('select atlas hub')
    await expectNodes('atlas-hub-1')

    expect(latestProps().filters).toBe(EXPLORER_QUERY_FILTERS)
    expect(latestProps().layout).toBe('forceDirected')
    expect(latestProps().displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    expect(latestProps().protectedNodeIds).toEqual(['atlas-hub-1'])
    expect(latestProps().loaders).toBe(relateInspectorLoaders)
  })
})
