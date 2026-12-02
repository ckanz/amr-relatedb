// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ACTIVE_QUERY } from '../../queryPresets'
import { DEFAULT_GRAPH_DISPLAY_OPTIONS } from '../../types/amr'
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
    displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS },
    pathwayFound: null,
    onQueryChange: vi.fn(),
    onFiltersChange: vi.fn(),
    onDisplayOptionsChange: vi.fn(),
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

  it('exposes five maximum-node options and emits merged filters on change', async () => {
    const user = userEvent.setup()
    const { props } = renderSidebar()

    await user.click(screen.getByRole('combobox', { name: 'Maximum nodes' }))

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '100',
      '250',
      '500',
      '1,000',
      'Max',
    ])

    await user.click(screen.getByRole('option', { name: 'Max' }))

    expect(props.onFiltersChange).toHaveBeenCalledExactlyOnceWith({
      ...props.filters,
      maxNodes: 'max',
    })
    expect(props.onQueryChange).not.toHaveBeenCalled()
    expect(props.onDisplayOptionsChange).not.toHaveBeenCalled()
  })

  it('describes gene-family grouping as working in both force-directed and hierarchical layouts', () => {
    renderSidebar()

    expect(
      screen.getByText(/cluster together in the Force-Directed and Hierarchical layouts/),
    ).toBeDefined()
  })

  it('reflects gene-family grouping and emits only display options when toggled', async () => {
    const user = userEvent.setup()
    const { props, rerender } = renderSidebar()
    const familySwitch = screen.getByRole('switch', { name: 'Group genes by family' })

    expect((familySwitch as HTMLInputElement).checked).toBe(false)

    await user.click(familySwitch)

    expect(props.onDisplayOptionsChange).toHaveBeenCalledExactlyOnceWith({
      ...DEFAULT_GRAPH_DISPLAY_OPTIONS,
      groupByGeneFamily: true,
    })
    expect(props.onFiltersChange).not.toHaveBeenCalled()

    rerender(
      <ExplorerSidebar {...props} displayOptions={{ ...DEFAULT_GRAPH_DISPLAY_OPTIONS, groupByGeneFamily: true }} />,
    )
    expect(
      (screen.getByRole('switch', { name: 'Group genes by family' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
  })

  it('disables every control when disabled', () => {
    renderSidebar({ disabled: true })

    for (const name of ['Pathogens', 'Browse', 'Pathway']) {
      expect(screen.getByRole('tab', { name }).getAttribute('aria-disabled')).toBe('true')
    }

    for (const label of ['Minimum prevalence', 'Maximum nodes']) {
      expect((screen.getByRole('combobox', { name: label }) as HTMLInputElement).disabled).toBe(true)
    }

    for (const label of [
      'Priority pathogens only',
      'Include strict variants',
      'Group genes by family',
    ]) {
      expect((screen.getByRole('switch', { name: label }) as HTMLInputElement).disabled).toBe(true)
    }
  })
})
