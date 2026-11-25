// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ACTIVE_QUERY } from '../../queryPresets'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  DEFAULT_QUERY_FILTERS,
} from '../../types/amr'
import { ExplorerSidebar, type ExplorerSidebarProps } from '../ExplorerSidebar'

const PRESETS = [
  ['Superbug Hubs', 'High-impact pathogens and their resistance networks'],
  ['Carbapenem Resistance', 'Trace genes and organisms linked to carbapenems'],
  ['Efflux Pumps', 'Explore efflux mechanisms across pathogens'],
] as const

function makeProps(overrides: Partial<ExplorerSidebarProps> = {}): ExplorerSidebarProps {
  return {
    filters: { ...DEFAULT_QUERY_FILTERS },
    disabled: false,
    activeQuery: DEFAULT_ACTIVE_QUERY,
    displayOptions: { ...DEFAULT_GRAPH_DISPLAY_OPTIONS },
    onQueryChange: vi.fn(),
    onFiltersChange: vi.fn(),
    onDisplayOptionsChange: vi.fn(),
    ...overrides,
  }
}

function renderSidebar(overrides: Partial<ExplorerSidebarProps> = {}) {
  const props = makeProps(overrides)
  return { props, ...render(<ExplorerSidebar {...props} />) }
}

afterEach(cleanup)

describe('ExplorerSidebar', () => {
  it('renders all three presets with their descriptions', () => {
    renderSidebar()

    for (const [label, description] of PRESETS) {
      expect(screen.getByRole('button', { name: new RegExp(label) })).toBeDefined()
      expect(screen.getByText(description)).toBeDefined()
    }
  })

  it('exposes four maximum-node options and emits merged filters on change', async () => {
    const user = userEvent.setup()
    const { props } = renderSidebar()

    await user.click(screen.getByRole('combobox', { name: 'Maximum nodes' }))

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '100',
      '250',
      '500',
      '1,000',
    ])

    await user.click(screen.getByRole('option', { name: '500' }))

    expect(props.onFiltersChange).toHaveBeenCalledExactlyOnceWith({
      ...props.filters,
      maxNodes: 500,
    })
    expect(props.onQueryChange).not.toHaveBeenCalled()
    expect(props.onDisplayOptionsChange).not.toHaveBeenCalled()
  })

  it('reflects gene-family grouping and emits only display options when toggled', async () => {
    const user = userEvent.setup()
    const { props, rerender } = renderSidebar()
    const familySwitch = screen.getByRole('switch', { name: 'Group genes by family' })

    expect((familySwitch as HTMLInputElement).checked).toBe(false)

    await user.click(familySwitch)

    expect(props.onDisplayOptionsChange).toHaveBeenCalledExactlyOnceWith({
      groupByGeneFamily: true,
    })
    expect(props.onFiltersChange).not.toHaveBeenCalled()

    rerender(
      <ExplorerSidebar {...props} displayOptions={{ groupByGeneFamily: true }} />,
    )
    expect(
      (screen.getByRole('switch', { name: 'Group genes by family' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
  })

  it('disables every control when disabled', () => {
    renderSidebar({ disabled: true })

    for (const [label] of PRESETS) {
      expect((screen.getByRole('button', { name: new RegExp(label) }) as HTMLButtonElement).disabled).toBe(
        true,
      )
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
