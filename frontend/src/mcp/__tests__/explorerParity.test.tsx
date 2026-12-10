// @vitest-environment jsdom
import '../../test/setupDom'

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App, UseAppOptions } from '@modelcontextprotocol/ext-apps/react'
import AppUnderTest from '../../App'
import type { GraphWorkspaceProps } from '../../components/GraphWorkspace'
import { getDefaultLandingPathogen } from '../../db/pathogenQueries'
import { executeActiveQuery, type ActiveQuery } from '../../queryPresets'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  EXPLORER_QUERY_FILTERS,
  type GraphData,
  type GraphNode,
  type NodeLabel,
} from '../../types/amr'
import type { GraphQueryResult } from '../../types/graphQuery'
import { McpWidget } from '../../mcp-widget'

const mocks = vi.hoisted(() => ({
  app: {
    ontoolresult: undefined as ((result: unknown) => void) | undefined,
    updateModelContext: vi.fn().mockResolvedValue({}),
    callServerTool: vi.fn(),
    sendSizeChanged: vi.fn().mockResolvedValue(undefined),
  },
  workspaceProps: [] as GraphWorkspaceProps[],
}))

vi.mock('@modelcontextprotocol/ext-apps/react', () => ({
  useApp: (options: UseAppOptions) => {
    options.onAppCreated?.(mocks.app as unknown as App)
    return { app: mocks.app as unknown as App, isConnected: true, error: null }
  },
  useHostStyles: vi.fn(),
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

vi.mock('../../components/TopNavBar', () => ({
  default: ({ onQueryChange }: { onQueryChange: (query: ActiveQuery) => void }) => (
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
  ),
}))

vi.mock('../../components/ExplorerSidebar', () => ({
  default: () => <div data-testid="explorer-sidebar" />,
}))

// Records every GraphWorkspace render from both entry points, and exposes the
// canvas layout control so the test can pin a layout on either side.
vi.mock('../../components/GraphWorkspace', () => ({
  default: (props: GraphWorkspaceProps) => {
    mocks.workspaceProps.push(props)
    return (
      <div data-testid="graph-workspace">
        <button type="button" onClick={() => props.onLayoutChange('circular')}>
          pin circular
        </button>
      </div>
    )
  },
}))

const LANDING = { id: 'path-landing', name: 'Landing pathogen' }

function makeNode(id: string, label: NodeLabel = 'Pathogen'): GraphNode {
  return { id, label, properties: { name: id } }
}

function resultOf(graph: GraphData): GraphQueryResult {
  return { data: graph, truncated: false, elapsedMs: 1 }
}

/** The same comparison result both entry points must render identically. */
const COMPARE_GRAPH: GraphData = {
  nodes: [makeNode('path-a'), makeNode('path-b'), makeNode('gene-1', 'ResistanceGene')],
  rels: [
    {
      id: 'rel-a',
      from: 'path-a',
      to: 'gene-1',
      type: 'HARBORS',
      properties: {},
    },
    {
      id: 'rel-b',
      from: 'path-b',
      to: 'gene-1',
      type: 'HARBORS',
      properties: {},
    },
  ],
}

/** The compare tool result carrying the server hints for the same graph. */
function compareToolResult() {
  return {
    content: [{ type: 'text', text: 'comparison' }],
    structuredContent: {
      graph: COMPARE_GRAPH,
      filters: { priorityOnly: true, minPrevalence: 0.25, includeStrictVariants: false },
      layout: 'forceDirected',
      displayOptions: DEFAULT_GRAPH_DISPLAY_OPTIONS,
      protectedNodeIds: ['path-a', 'path-b'],
      nodeDetails: {},
      prevalence: {},
      truncated: false,
      elapsedMs: 3,
    },
  }
}

function latestProps(): GraphWorkspaceProps {
  const props = mocks.workspaceProps.at(-1)
  if (props === undefined) {
    throw new Error('GraphWorkspace was not rendered')
  }
  return props
}

/** Waits until the latest workspace render holds exactly these node IDs. */
async function expectNodes(...ids: string[]): Promise<void> {
  await waitFor(() =>
    expect([...latestProps().graphState.nodes.keys()].sort()).toEqual([...ids].sort()),
  )
}

async function clickButton(name: string): Promise<void> {
  await userEvent.setup().click(screen.getByRole('button', { name }))
}

function emitToolResult(result: unknown) {
  act(() => {
    mocks.app.ontoolresult?.(result)
  })
}

beforeEach(() => {
  mocks.app.ontoolresult = undefined
  mocks.workspaceProps.length = 0
  vi.mocked(executeActiveQuery)
    .mockReset()
    .mockImplementation(async (query: ActiveQuery) =>
      // The landing query is also a pathogens query; only the two-pathogen
      // comparison loads the compared graph.
      query.type === 'pathogens' && query.pathogenIds.includes('path-b')
        ? resultOf(COMPARE_GRAPH)
        : resultOf(graphOfLanding()),
    )
  vi.mocked(getDefaultLandingPathogen).mockReset().mockResolvedValue(LANDING)
})

function graphOfLanding(): GraphData {
  return { nodes: [makeNode(LANDING.id)], rels: [] }
}

afterEach(cleanup)

describe('Canvas tab and MCP widget parity', () => {
  it('passes identical workspace props for the same comparison result', async () => {
    // The app's Canvas tab loads the comparison through its query runner.
    const app = render(<AppUnderTest />)
    await expectNodes(LANDING.id)
    await clickButton('load pathogen compare')
    await expectNodes('path-a', 'path-b', 'gene-1')
    const appProps = latestProps()
    app.unmount()
    mocks.workspaceProps.length = 0

    // The widget receives the same comparison as a tool result with hints.
    render(<McpWidget />)
    emitToolResult(compareToolResult())
    await expectNodes('path-a', 'path-b', 'gene-1')
    const widgetProps = latestProps()

    expect(widgetProps.filters).toBe(appProps.filters)
    expect(widgetProps.filters).toBe(EXPLORER_QUERY_FILTERS)
    expect(widgetProps.layout).toBe(appProps.layout)
    expect(widgetProps.layout).toBe('forceDirected')
    expect(widgetProps.displayOptions).toEqual(appProps.displayOptions)
    expect(widgetProps.displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    expect([...(widgetProps.protectedNodeIds ?? [])]).toEqual([
      ...(appProps.protectedNodeIds ?? []),
    ])
    expect([...(widgetProps.protectedNodeIds ?? [])]).toEqual(['path-a', 'path-b'])
    expect(widgetProps.isReady).toBe(appProps.isReady)
  })

  it('keeps a user-pinned layout on both sides when new results arrive', async () => {
    const app = render(<AppUnderTest />)
    await expectNodes(LANDING.id)
    await clickButton('pin circular')
    await clickButton('load pathogen compare')
    await expectNodes('path-a', 'path-b', 'gene-1')
    expect(latestProps().layout).toBe('circular')
    app.unmount()
    mocks.workspaceProps.length = 0

    render(<McpWidget />)
    emitToolResult(compareToolResult())
    await expectNodes('path-a', 'path-b', 'gene-1')
    await clickButton('pin circular')
    // A later result suggests force-directed; the user's pick must stick.
    emitToolResult({
      ...compareToolResult(),
      structuredContent: {
        ...compareToolResult().structuredContent,
        graph: graphOfLanding(),
        protectedNodeIds: [LANDING.id],
      },
    })
    await expectNodes(LANDING.id)
    expect(latestProps().layout).toBe('circular')
    expect([...(latestProps().protectedNodeIds ?? [])]).toEqual([LANDING.id])
  })
})
