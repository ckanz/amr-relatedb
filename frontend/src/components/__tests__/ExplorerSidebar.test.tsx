// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ACTIVE_QUERY } from '../../queryPresets'
import { makeDefaultFilters, renderWithProps } from '../../test/componentTestUtils'
import { ExplorerSidebar, type ExplorerSidebarProps } from '../ExplorerSidebar'

const browseQueryMocks = vi.hoisted(() => ({
  listBrowseEntities: vi.fn(),
}))

const atlasQueryMocks = vi.hoisted(() => ({
  getAtlasHubSummaries: vi.fn(),
}))

vi.mock('../../db/browseQueries', () => browseQueryMocks)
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
    activeQuery: DEFAULT_ACTIVE_QUERY,
    pathwayFound: null,
    onQueryChange: vi.fn(),
    ...overrides,
  }
}

function renderSidebar(overrides: Partial<ExplorerSidebarProps> = {}) {
  return renderWithProps(ExplorerSidebar, makeProps(overrides))
}

beforeEach(() => {
  browseQueryMocks.listBrowseEntities.mockReset()
  browseQueryMocks.listBrowseEntities.mockResolvedValue([])
  atlasQueryMocks.getAtlasHubSummaries.mockReset()
  atlasQueryMocks.getAtlasHubSummaries.mockResolvedValue([])
})

afterEach(cleanup)

describe('ExplorerSidebar', () => {
  it('uses Pathogens as the first and default mode tab', async () => {
    renderSidebar()

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Pathogens',
      'Browse',
      'Pathway',
    ])
    expect(screen.getByRole('tab', { name: 'Pathogens' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    expect(screen.getByRole('tab', { name: 'Browse' }).getAttribute('aria-selected')).toBe(
      'false',
    )
    expect(await screen.findByRole('list', { name: 'Pathogens' })).toBeDefined()
    expect(atlasQueryMocks.getAtlasHubSummaries).toHaveBeenCalledWith(
      'Pathogen',
      expect.objectContaining({ maxNodes: 100 }),
    )
    expect(screen.queryByRole('list', { name: 'Browse Pathogen' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Superbug Hubs/ })).toBeNull()
  })

  it('focuses a pathogen from the Pathogens tab', async () => {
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

  it('keeps every preset reachable as Quick views inside Browse', async () => {
    const user = userEvent.setup()
    renderSidebar()

    await user.click(screen.getByRole('tab', { name: 'Browse' }))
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
    expect(await screen.findByRole('list', { name: 'Browse Pathogen' })).toBeDefined()
  })

  it('mounts the entity browser when Browse is selected', async () => {
    const user = userEvent.setup()
    renderSidebar()

    await user.click(screen.getByRole('tab', { name: 'Browse' }))

    expect(await screen.findByRole('list', { name: 'Browse Pathogen' })).toBeDefined()
    expect(screen.queryByRole('list', { name: 'Pathogens' })).toBeNull()
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledWith(
      'Pathogen',
      expect.objectContaining({ maxNodes: 100 }),
    )
  })

  it('mounts the pathway finder when Pathway is selected', async () => {
    const user = userEvent.setup()
    const { props } = renderSidebar()

    await user.click(screen.getByRole('tab', { name: 'Pathway' }))

    expect(await screen.findByRole('combobox', { name: 'Pathogen' })).toBeDefined()
    expect(screen.getByRole('combobox', { name: 'Drug class' })).toBeDefined()
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledWith('Pathogen', props.filters)
    expect(browseQueryMocks.listBrowseEntities).toHaveBeenCalledWith('DrugClass', props.filters)
    expect(screen.queryByRole('list', { name: 'Pathogens' })).toBeNull()
  })

  it('keeps preset buttons on the preset query variant', async () => {
    const user = userEvent.setup()
    const { props } = renderSidebar()

    await user.click(screen.getByRole('tab', { name: 'Browse' }))
    await user.click(screen.getByText('Quick views'))
    await user.click(screen.getByRole('button', { name: /Carbapenem Resistance/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith({
      type: 'preset',
      presetId: 'carbapenem-resistance',
    })
  })

  it('forwards Browse entity selection as a browseHub query', async () => {
    const user = userEvent.setup()
    const entity = {
      id: 'path_klebsiella',
      name: 'Klebsiella pneumoniae',
      label: 'Pathogen',
      geneCount: 12,
      plasmidBorneCount: 4,
      isPriority: true,
    } as const
    browseQueryMocks.listBrowseEntities.mockResolvedValue([entity])
    const { props } = renderSidebar()
    await user.click(screen.getByRole('tab', { name: 'Browse' }))

    await user.click(await screen.findByRole('button', { name: /Klebsiella pneumoniae/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith({
      type: 'browseHub',
      nodeId: entity.id,
      label: entity.label,
      name: entity.name,
    })
  })

  it('no longer renders the privacy data note footer', async () => {
    renderSidebar()

    expect(await screen.findByRole('list', { name: 'Pathogens' })).toBeDefined()
    expect(screen.queryByText('Browser-native graph')).toBeNull()
    expect(screen.queryByText(/No data leaves your device/)).toBeNull()
    expect(screen.queryByText('Private by design')).toBeNull()
  })

  it('disables every control when disabled', () => {
    renderSidebar({ disabled: true })

    for (const name of ['Pathogens', 'Browse', 'Pathway']) {
      expect(screen.getByRole('tab', { name }).getAttribute('aria-disabled')).toBe('true')
    }
  })
})
