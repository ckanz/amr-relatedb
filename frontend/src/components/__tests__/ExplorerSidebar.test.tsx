// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ACTIVE_QUERY } from '../../queryPresets'
import { makeDefaultFilters, renderWithProps } from '../../test/componentTestUtils'
import { ExplorerSidebar, type ExplorerSidebarProps } from '../ExplorerSidebar'

const atlasQueryMocks = vi.hoisted(() => ({
  getAtlasHubSummaries: vi.fn(),
}))

vi.mock('../../db/atlasQueries', () => atlasQueryMocks)

const PRESETS = [
  ['Superbug Hubs', 'High-impact pathogens and their resistance networks'],
  ['Carbapenem Resistance', 'Trace genes and organisms linked to carbapenems'],
  ['Efflux Pumps', 'Explore efflux mechanisms across pathogens'],
] as const

const PATHOGEN_SUMMARY = {
  id: 'path_klebsiella',
  name: 'Klebsiella pneumoniae',
  label: 'Pathogen',
  isPriority: true,
  geneCount: 12,
  plasmidBorneCount: 4,
  plasmidSharePct: 33.3,
} as const

function makeProps(overrides: Partial<ExplorerSidebarProps> = {}): ExplorerSidebarProps {
  return {
    filters: makeDefaultFilters(),
    disabled: false,
    isQuerying: false,
    activeQuery: DEFAULT_ACTIVE_QUERY,
    graphNodes: new Map(),
    onQueryChange: vi.fn(),
    ...overrides,
  }
}

function renderSidebar(overrides: Partial<ExplorerSidebarProps> = {}) {
  return renderWithProps(ExplorerSidebar, makeProps(overrides))
}

beforeEach(() => {
  atlasQueryMocks.getAtlasHubSummaries.mockReset()
  atlasQueryMocks.getAtlasHubSummaries.mockResolvedValue([])
})

afterEach(cleanup)

describe('ExplorerSidebar', () => {
  it('shows Pathogens and Quick views without a mode tab or Pathway finder', async () => {
    renderSidebar()

    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Pathogen' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Drug class' })).toBeNull()
    expect(screen.getByText('Quick views')).toBeDefined()
    expect(await screen.findByRole('list', { name: 'Pathogens' })).toBeDefined()
    expect(atlasQueryMocks.getAtlasHubSummaries).toHaveBeenCalledWith(
      'Pathogen',
      expect.objectContaining({ maxNodes: 100 }),
    )
  })

  it('focuses a pathogen from the pathogen list', async () => {
    const user = userEvent.setup()
    atlasQueryMocks.getAtlasHubSummaries.mockResolvedValue([PATHOGEN_SUMMARY])
    const { props } = renderSidebar()

    await user.click(await screen.findByRole('button', { name: /Klebsiella pneumoniae/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith({
      type: 'pathogens',
      pathogenIds: ['path_klebsiella'],
      pathogenNames: ['Klebsiella pneumoniae'],
    })
  })

  it('keeps every preset reachable as Quick views', async () => {
    const user = userEvent.setup()
    renderSidebar()

    await user.click(screen.getByText('Quick views'))

    for (const [label, description] of PRESETS) {
      expect(screen.getByRole('button', { name: new RegExp(label) })).toBeDefined()
      expect(screen.getByText(description)).toBeDefined()
    }
    expect(
      screen.getByRole('button', { name: /Superbug Hubs/ }).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(
      screen.getByRole('button', { name: /Efflux Pumps/ }).getAttribute('aria-pressed'),
    ).toBe('false')
    expect(await screen.findByRole('list', { name: 'Pathogens' })).toBeDefined()
  })

  it('keeps preset buttons on the preset query variant', async () => {
    const user = userEvent.setup()
    const { props } = renderSidebar()

    await user.click(screen.getByText('Quick views'))
    await user.click(screen.getByRole('button', { name: /Carbapenem Resistance/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith({
      type: 'preset',
      presetId: 'carbapenem-resistance',
    })
  })

  it('no longer renders the privacy data note footer', async () => {
    renderSidebar()

    expect(await screen.findByRole('list', { name: 'Pathogens' })).toBeDefined()
    expect(screen.queryByText('Browser-native graph')).toBeNull()
    expect(screen.queryByText(/No data leaves your device/)).toBeNull()
    expect(screen.queryByText('Private by design')).toBeNull()
  })

  it('disables the pathogen controls while the database is unavailable', () => {
    renderSidebar({ disabled: true })

    expect((screen.getByRole('textbox', { name: 'Filter pathogens' }) as HTMLInputElement).disabled).toBe(
      true,
    )
    expect(
      (screen.getByRole('checkbox', { name: 'Show selected pathogens only' }) as HTMLInputElement)
        .disabled,
    ).toBe(true)
  })
})
