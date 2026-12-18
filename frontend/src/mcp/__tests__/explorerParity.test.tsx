// @vitest-environment jsdom
import '../../test/setupDom'

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App, UseAppOptions } from '@modelcontextprotocol/ext-apps/react'
import type NVL from '@neo4j-nvl/base'
import type { InteractiveNvlWrapperProps } from '@neo4j-nvl/react'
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
    getHostContext: vi.fn(),
  },
  workspaceProps: [] as GraphWorkspaceProps[],
  nvl: {
    wrapper: vi.fn(),
    fit: vi.fn(),
    getNodes: vi.fn(),
    getNodePositions: vi.fn(),
    getScale: vi.fn(),
    getPan: vi.fn(),
    setZoom: vi.fn(),
    restart: vi.fn(),
    setNodePositions: vi.fn(),
  },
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

// WebGL cannot run under jsdom; substitute the recording NVL wrapper so the real
// GraphCanvas (and its overlays) renders inside both entry points.
vi.mock('@neo4j-nvl/react', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')

  return {
    StaticPictureWrapper: vi.fn(() => null),
    InteractiveNvlWrapper: forwardRef<NVL, InteractiveNvlWrapperProps>(
      function MockInteractiveNvlWrapper(props, ref) {
        useImperativeHandle(
          ref,
          () =>
            ({
              getNodes: mocks.nvl.getNodes,
              getNodePositions: mocks.nvl.getNodePositions,
              fit: mocks.nvl.fit,
              getScale: mocks.nvl.getScale,
              getPan: mocks.nvl.getPan,
              setZoom: mocks.nvl.setZoom,
              restart: mocks.nvl.restart,
              setNodePositions: mocks.nvl.setNodePositions,
            }) as unknown as NVL,
        )
        mocks.nvl.wrapper(props)
        return <div data-testid="nvl-wrapper" />
      },
    ),
  }
})

// The inspector is app-chrome-adjacent (its snapshots are the documented data-source
// difference), so a stand-in keeps the parity focus on the workspace props.
vi.mock('../../components/InspectorDrawer', () => ({
  default: () => <div data-testid="inspector-drawer" />,
}))

// Records every GraphWorkspace render from both entry points while rendering the real
// workspace, so the captured props are the ones the real canvas actually receives.
vi.mock('../../components/GraphWorkspace', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../components/GraphWorkspace')>()
  return {
    default: (props: GraphWorkspaceProps) => {
      mocks.workspaceProps.push(props)
      return <actual.default {...props} />
    },
  }
})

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

function graphOfLanding(): GraphData {
  return { nodes: [makeNode(LANDING.id)], rels: [] }
}

/** The widget's landing result: same graph and protection as the app's landing query. */
function landingToolResult() {
  return {
    content: [{ type: 'text', text: 'landing' }],
    structuredContent: {
      graph: graphOfLanding(),
      filters: {},
      protectedNodeIds: [LANDING.id],
      nodeDetails: {},
      prevalence: {},
      truncated: false,
      elapsedMs: 1,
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

async function clickButton(name: string | RegExp): Promise<void> {
  await userEvent.setup().click(screen.getByRole('button', { name }))
}

function emitToolResult(result: unknown) {
  act(() => {
    mocks.app.ontoolresult?.(result)
  })
}

/**
 * Data-source-agnostic snapshot of the rendered graph: the node ID set plus every
 * relationship's endpoints and type, so two independent graph stores can be compared
 * by contents rather than identity.
 */
function graphSnapshot(props: GraphWorkspaceProps) {
  return {
    nodes: [...props.graphState.nodes.keys()].sort(),
    relationships: [...props.graphState.relationships.values()]
      .map((rel) => ({ from: rel.from, to: rel.to, type: rel.type }))
      .sort((left, right) =>
        `${left.from}${left.to}${left.type}`.localeCompare(`${right.from}${right.to}${right.type}`),
      ),
  }
}

/**
 * Asserts the shared workspace props are identical apart from the documented
 * data-source fields (`expansion` internals, `loaders`, `emptyStateDescription`,
 * `as`, and the `graphState` store identity — whose contents are compared instead).
 */
function expectSharedPropsEqual(appProps: GraphWorkspaceProps, widgetProps: GraphWorkspaceProps) {
  // The explorer filters are the module constant on both sides.
  expect(widgetProps.filters).toBe(appProps.filters)
  expect(widgetProps.filters).toBe(EXPLORER_QUERY_FILTERS)
  expect(widgetProps.layout).toBe(appProps.layout)
  expect(widgetProps.displayOptions).toEqual(appProps.displayOptions)
  expect([...(widgetProps.protectedNodeIds ?? [])]).toEqual([...(appProps.protectedNodeIds ?? [])])
  expect(widgetProps.isReady).toBe(appProps.isReady)
  expect(graphSnapshot(widgetProps)).toEqual(graphSnapshot(appProps))
}

/** The scripted interaction sequence run identically on both entry points. */
async function runInteractionSequence(side: 'app' | 'widget'): Promise<void> {
  if (side === 'app') {
    render(<AppUnderTest />)
    await expectNodes(LANDING.id)
  } else {
    render(<McpWidget />)
    emitToolResult(landingToolResult())
    await expectNodes(LANDING.id)
  }

  // 1. Toggle a layer (the Mechanism pill, which also covers USES_MECHANISM links).
  await clickButton(/Mechanism/)

  // 2. Pick a layout through the shared canvas controls.
  await clickButton('Circular')

  // 3. Receive a new result that suggests the force-directed layout.
  if (side === 'app') {
    await clickButton('load pathogen compare')
  } else {
    // No displayOptions hint: like the app's query runner, options must persist.
    const result = compareToolResult()
    delete (result.structuredContent as Record<string, unknown>).displayOptions
    emitToolResult(result)
  }
  await expectNodes('path-a', 'path-b', 'gene-1')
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
  mocks.nvl.getNodes.mockReset().mockReturnValue([])
  mocks.nvl.getNodePositions.mockReset().mockReturnValue([])
  mocks.nvl.getScale.mockReset().mockReturnValue(1)
  mocks.nvl.getPan.mockReset().mockReturnValue({ x: 0, y: 0 })
  // The backdrop repaint scheduler is driven by rAF; queue frames without flushing
  // (the parity assertions never inspect painted pixels).
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
})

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

    expectSharedPropsEqual(appProps, widgetProps)
    expect(widgetProps.layout).toBe('forceDirected')
    expect(widgetProps.displayOptions).toEqual(DEFAULT_GRAPH_DISPLAY_OPTIONS)
    expect([...(widgetProps.protectedNodeIds ?? [])]).toEqual(['path-a', 'path-b'])
  })

  it('stays identical after the same interaction sequence on both sides', async () => {
    await runInteractionSequence('app')
    const appProps = latestProps()
    cleanup()
    mocks.workspaceProps.length = 0

    await runInteractionSequence('widget')
    const widgetProps = latestProps()

    expectSharedPropsEqual(appProps, widgetProps)
    // The user's picks survive the force-directed suggestion of the new result.
    expect(widgetProps.layout).toBe('circular')
    expect(widgetProps.displayOptions).toEqual({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      showMechanisms: true,
      showUsesMechanism: true,
    })
    expect([...(widgetProps.protectedNodeIds ?? [])]).toEqual(['path-a', 'path-b'])
  })

  it('keeps a user-pinned layout on both sides when new results arrive', async () => {
    const app = render(<AppUnderTest />)
    await expectNodes(LANDING.id)
    await clickButton('Circular')
    await clickButton('load pathogen compare')
    await expectNodes('path-a', 'path-b', 'gene-1')
    expect(latestProps().layout).toBe('circular')
    app.unmount()
    mocks.workspaceProps.length = 0

    render(<McpWidget />)
    emitToolResult(compareToolResult())
    await expectNodes('path-a', 'path-b', 'gene-1')
    await clickButton('Circular')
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

  it('renders the graph key and minimap overlays on both entry points', async () => {
    // App's Canvas tab.
    const app = render(<AppUnderTest />)
    await expectNodes(LANDING.id)
    await clickButton('load pathogen compare')
    await expectNodes('path-a', 'path-b', 'gene-1')
    expect(screen.getByRole('complementary', { name: 'Graph key' })).toBeDefined()
    expect(document.querySelector('[aria-label="Graph minimap"]')).not.toBeNull()
    app.unmount()

    // MCP widget.
    render(<McpWidget />)
    emitToolResult(compareToolResult())
    await expectNodes('path-a', 'path-b', 'gene-1')
    expect(screen.getByRole('complementary', { name: 'Graph key' })).toBeDefined()
    expect(document.querySelector('[aria-label="Graph minimap"]')).not.toBeNull()
  })
})
