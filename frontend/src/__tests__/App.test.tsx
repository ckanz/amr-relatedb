// @vitest-environment jsdom
import '../test/setupDom'

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { ExplorerSidebarProps } from '../components/ExplorerSidebar'
import type { GraphCanvasProps } from '../components/GraphCanvas'
import type { TopNavBarProps } from '../components/TopNavBar'
import { getDefaultLandingPathogen } from '../db/pathogenQueries'
import { hydrateDatabase, loadSeed } from '../db/seedLoader'
import { executeActiveQuery } from '../queryPresets'
import { installMatchMedia, removeMatchMedia, type MatchMediaMock } from '../test/matchMediaMock'
import { deferred, makeDefaultFilters } from '../test/componentTestUtils'
import { EXPLORER_QUERY_FILTERS, type AmrSeed, type GraphNode } from '../types/amr'
import type { GraphQueryResult } from '../types/graphQuery'

vi.mock('@relate/relate-wasm', () => ({ default: vi.fn() }))
vi.mock('@relate/relate-wasm/relate_bg.wasm?url', () => ({ default: 'test.wasm' }))
vi.mock('../db/relateClient', () => ({
  configureRelateInit: vi.fn(),
  onEngineReset: vi.fn(() => vi.fn()),
}))
vi.mock('../db/seedLoader', () => ({ hydrateDatabase: vi.fn(), loadSeed: vi.fn() }))
vi.mock('../hydrationTiming', () => ({
  beginHydration: vi.fn(),
  completeHydration: vi.fn(),
  markSeedFetchEnd: vi.fn(),
  markSeedFetchStart: vi.fn(),
}))
vi.mock('../db/queries', () => ({ expandNodeNeighborhood: vi.fn() }))
vi.mock('../db/pathogenQueries', () => ({ getDefaultLandingPathogen: vi.fn() }))
vi.mock('../db/inspectorLoaders', () => ({
  relateInspectorLoaders: { loadDetails: vi.fn(), loadBreakdown: vi.fn() },
}))
vi.mock('../queryPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../queryPresets')>()),
  executeActiveQuery: vi.fn(),
}))

vi.mock('../components/TopNavBar', () => ({
  default: ({
    disabled,
    queryError,
    onDismissQueryError,
    theme,
    onThemeChange,
  }: TopNavBarProps) => (
    <div data-testid="top-nav" data-disabled={disabled} data-theme={theme}>
      <span>{disabled ? 'Preparing database' : 'Local database ready'}</span>
      <button type="button" onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}>
        Toggle theme
      </button>
      {queryError !== null && (
        <>
          <span>{queryError}</span>
          <button type="button" onClick={onDismissQueryError}>
            Dismiss query error
          </button>
        </>
      )}
    </div>
  ),
}))
vi.mock('../components/ExplorerSidebar', () => ({
  default: ({ disabled, graphNodes }: ExplorerSidebarProps) => (
    <div
      data-testid="explorer-sidebar"
      data-disabled={disabled}
      data-graph-node-ids={Array.from(graphNodes.keys()).join(',')}
    />
  ),
}))
vi.mock('../components/GraphCanvas', () => ({
  default: ({ isReady, displayOptions, onDisplayOptionsChange }: GraphCanvasProps) => (
    <div data-testid="graph-canvas" data-ready={isReady}>
      <button
        type="button"
        onClick={() =>
          onDisplayOptionsChange({
            ...displayOptions,
            showPathogens: !displayOptions.showPathogens,
          })
        }
      >
        Toggle pathogens
      </button>
    </div>
  ),
}))
vi.mock('../components/InspectorDrawer', () => ({
  default: () => <div data-testid="inspector-drawer" />,
}))

const SEED: AmrSeed = {
  metadata: {
    cardVersion: 'test',
    prevalenceVersion: 'test',
    retrievedAt: '2026-01-01',
    priorityPathogens: [],
    counts: {
      pathogens: 0,
      genes: 0,
      drugClasses: 0,
      mechanisms: 0,
      harbors: 0,
      confersResistance: 0,
      usesMechanism: 0,
    },
    skippedPrevalenceAccessions: [],
  },
  pathogens: [],
  genes: [],
  drugClasses: [],
  mechanisms: [],
  harbors: [],
  confersResistance: [],
  usesMechanism: [],
}

const EMPTY_QUERY_RESULT: GraphQueryResult = {
  data: { nodes: [], rels: [] },
  truncated: false,
  elapsedMs: 1,
}

const LANDING_PATHOGEN = { id: 'path_klebsiella_pneumoniae', name: 'Klebsiella pneumoniae' }

afterEach(cleanup)

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  vi.mocked(loadSeed).mockResolvedValue(SEED)
  vi.mocked(hydrateDatabase).mockResolvedValue(undefined)
  vi.mocked(executeActiveQuery).mockResolvedValue(EMPTY_QUERY_RESULT)
  vi.mocked(getDefaultLandingPathogen).mockResolvedValue(LANDING_PATHOGEN)
})

describe('App hydration and query composition', () => {
  it('keeps the workspace disabled while loading and focuses the landing pathogen when ready', async () => {
    const hydration = deferred<void>()
    let reportProgress: ((stage: string, pct: number) => void) | undefined
    vi.mocked(hydrateDatabase).mockImplementation((_seed, onProgress) => {
      reportProgress = onProgress
      return hydration.promise
    })

    render(<App />)

    expect(screen.getByText('Loading CARD data…')).toBeDefined()
    expect(document.querySelector('.app-main')?.children).toHaveLength(1)
    expect(document.querySelector('.app-main')?.firstElementChild?.className).toBe(
      'app-canvas-region',
    )
    expect(screen.getByTestId('top-nav').getAttribute('data-disabled')).toBe('true')
    expect(screen.getByTestId('explorer-sidebar').getAttribute('data-disabled')).toBe('true')
    expect(screen.getByTestId('graph-canvas').getAttribute('data-ready')).toBe('false')
    expect(executeActiveQuery).not.toHaveBeenCalled()
    expect(getDefaultLandingPathogen).not.toHaveBeenCalled()

    await waitFor(() => expect(hydrateDatabase).toHaveBeenCalledOnce())
    act(() => reportProgress?.('Loading genes…', 50))
    expect(screen.getByText('Loading genes…')).toBeDefined()
    expect(screen.getByText('50.0%')).toBeDefined()

    await act(async () => {
      hydration.resolve()
      await hydration.promise
    })

    expect(await screen.findByText('Local database ready')).toBeDefined()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByTestId('top-nav').getAttribute('data-disabled')).toBe('false')
    expect(screen.getByTestId('explorer-sidebar').getAttribute('data-disabled')).toBe('false')
    expect(screen.getByTestId('graph-canvas').getAttribute('data-ready')).toBe('true')
    await waitFor(() =>
      expect(executeActiveQuery).toHaveBeenCalledExactlyOnceWith(
        {
          type: 'pathogens',
          pathogenIds: [LANDING_PATHOGEN.id],
          pathogenNames: [LANDING_PATHOGEN.name],
        },
        EXPLORER_QUERY_FILTERS,
      ),
    )
    expect(getDefaultLandingPathogen).toHaveBeenCalledWith(makeDefaultFilters())
    expect(executeActiveQuery).not.toHaveBeenCalledWith(
      { type: 'preset', presetId: 'superbug-hubs' },
      expect.anything(),
    )
  })

  it('shows hydration failures and returns through loading to ready on retry', async () => {
    const user = userEvent.setup()
    const retryHydration = deferred<void>()
    vi.mocked(hydrateDatabase)
      .mockRejectedValueOnce(new Error('Database setup failed'))
      .mockReturnValueOnce(retryHydration.promise)

    render(<App />)

    expect(await screen.findByText('Unable to prepare the graph')).toBeDefined()
    expect(screen.getByText('Database setup failed')).toBeDefined()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByTestId('graph-canvas').getAttribute('data-ready')).toBe('false')
    expect(executeActiveQuery).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Retry database setup' }))

    expect(screen.getByText('Loading CARD data…')).toBeDefined()
    expect(screen.queryByText('Database setup failed')).toBeNull()

    await act(async () => {
      retryHydration.resolve()
      await retryHydration.promise
    })

    expect(await screen.findByText('Local database ready')).toBeDefined()
    expect(screen.getByTestId('graph-canvas').getAttribute('data-ready')).toBe('true')
    await waitFor(() => expect(executeActiveQuery).toHaveBeenCalledOnce())
    expect(loadSeed).toHaveBeenCalledOnce()
    expect(hydrateDatabase).toHaveBeenCalledTimes(2)
  })

  it('keeps sidebar pathogen selection in sync with the visible pathogen layer', async () => {
    const pathogen: GraphNode = {
      id: LANDING_PATHOGEN.id,
      label: 'Pathogen',
      properties: { name: LANDING_PATHOGEN.name },
    }
    const otherPathogen: GraphNode = {
      id: 'path_other',
      label: 'Pathogen',
      properties: { name: 'Other pathogen' },
    }
    vi.mocked(executeActiveQuery).mockResolvedValue({
      ...EMPTY_QUERY_RESULT,
      data: { nodes: [pathogen, otherPathogen], rels: [] },
    })
    const user = userEvent.setup()
    render(<App />)

    const sidebar = screen.getByTestId('explorer-sidebar')
    await waitFor(() =>
      expect(sidebar.getAttribute('data-graph-node-ids')).toBe(
        `${LANDING_PATHOGEN.id},path_other`,
      ),
    )

    // Hiding the pathogen layer keeps the focused (protected) pathogen visible,
    // so only the unprotected pathogen drops out of the sidebar.
    await user.click(screen.getByRole('button', { name: 'Toggle pathogens' }))
    expect(sidebar.getAttribute('data-graph-node-ids')).toBe(LANDING_PATHOGEN.id)

    await user.click(screen.getByRole('button', { name: 'Toggle pathogens' }))
    expect(sidebar.getAttribute('data-graph-node-ids')).toBe(
      `${LANDING_PATHOGEN.id},path_other`,
    )
  })

  it('surfaces and dismisses query failures after hydration', async () => {
    vi.mocked(executeActiveQuery).mockRejectedValueOnce(new Error('Query execution failed'))

    render(<App />)

    expect(await screen.findByText('Query execution failed')).toBeDefined()
    expect(screen.getByText('Local database ready')).toBeDefined()

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss query error' }))

    expect(screen.queryByText('Query execution failed')).toBeNull()
  })
})

function getShellTheme(): string | null {
  const shell = document.querySelector<HTMLElement>('.app-shell')
  return shell?.className.match(/ndl-theme-(dark|light)/)?.[1] ?? null
}

describe('App theme resolution', () => {
  let media: MatchMediaMock | null = null
  let restoreMissingMatchMedia: (() => void) | null = null

  afterEach(() => {
    media?.restore()
    media = null
    restoreMissingMatchMedia?.()
    restoreMissingMatchMedia = null
  })

  it('follows the system theme while no choice is stored', () => {
    media = installMatchMedia(true)
    render(<App />)

    expect(getShellTheme()).toBe('dark')
    expect(screen.getByTestId('top-nav').getAttribute('data-theme')).toBe('dark')

    act(() => media?.setMatches(false))

    expect(getShellTheme()).toBe('light')
    expect(screen.getByTestId('top-nav').getAttribute('data-theme')).toBe('light')
    expect(window.localStorage.getItem('amr-theme')).toBeNull()
  })

  it('falls back to dark when the system theme is unavailable', () => {
    restoreMissingMatchMedia = removeMatchMedia()
    render(<App />)

    expect(getShellTheme()).toBe('dark')
  })

  it('prefers a saved choice over the system theme', () => {
    window.localStorage.setItem('amr-theme', 'light')
    media = installMatchMedia(true)
    render(<App />)

    expect(getShellTheme()).toBe('light')
    act(() => media?.setMatches(true))
    expect(getShellTheme()).toBe('light')
  })

  it('applies the top bar toggle immediately and persists it across reloads', async () => {
    media = installMatchMedia(true)
    const user = userEvent.setup()
    const { unmount } = render(<App />)

    expect(getShellTheme()).toBe('dark')
    await user.click(screen.getByRole('button', { name: 'Toggle theme' }))

    expect(getShellTheme()).toBe('light')
    expect(window.localStorage.getItem('amr-theme')).toBe('light')

    unmount()
    act(() => media?.setMatches(true))
    render(<App />)

    expect(getShellTheme()).toBe('light')
  })
})
