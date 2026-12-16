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

vi.mock('../../db/directoryQueries', () => atlasQueryMocks)

const drugClassQueryMocks = vi.hoisted(() => ({
  getDrugClassDirectory: vi.fn(),
}))

vi.mock('../../db/drugClassQueries', () => drugClassQueryMocks)

const PRESETS = [
  ['Superbug Hubs', 'High-impact pathogens and their resistance networks'],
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
  drugClassQueryMocks.getDrugClassDirectory.mockReset()
  drugClassQueryMocks.getDrugClassDirectory.mockResolvedValue([])
})

afterEach(cleanup)

describe('ExplorerSidebar', () => {
  it('shows Pathogens | Antibiotics and Quick views without a Pathway finder', async () => {
    renderSidebar()

    expect(screen.getByRole('tab', { name: 'Pathogens' })).toBeDefined()
    expect(screen.getByRole('tab', { name: 'Antibiotics' })).toBeDefined()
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

  it('switches to the antibiotic directory and focuses a drug class', async () => {
    const user = userEvent.setup()
    drugClassQueryMocks.getDrugClassDirectory.mockResolvedValue([
      {
        id: 'drug_carbapenem',
        name: 'carbapenem',
        geneCount: 12,
        pathogenCount: 8,
        plasmidBorneCount: 4,
      },
    ])
    const { props } = renderSidebar()

    await user.click(screen.getByRole('tab', { name: 'Antibiotics' }))
    await user.click(await screen.findByRole('button', { name: /carbapenem/ }))

    expect(drugClassQueryMocks.getDrugClassDirectory).toHaveBeenCalledWith(
      expect.objectContaining({ maxNodes: 100 }),
    )
    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith({
      type: 'drugClasses',
      drugClassIds: ['drug_carbapenem'],
      drugClassNames: ['carbapenem'],
    })
    expect(screen.getByText('Quick views')).toBeDefined()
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
    await user.click(screen.getByRole('button', { name: /Efflux Pumps/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith({
      type: 'preset',
      presetId: 'efflux-pumps',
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
