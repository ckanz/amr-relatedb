// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DrugClassDirectoryEntry } from '../../db/drugClassQueries'
import type { ActiveQuery } from '../../queryPresets'
import { makeDefaultFilters, renderWithProps } from '../../test/componentTestUtils'
import type { GraphNode } from '../../types/amr'
import {
  AntibioticExplorerPanel,
  type AntibioticExplorerPanelProps,
} from '../AntibioticExplorerPanel'

const directoryMocks = vi.hoisted(() => ({ getDrugClassDirectory: vi.fn() }))
vi.mock('../../db/drugClassQueries', () => directoryMocks)

function makeAntibiotic(
  id: string,
  name: string,
  overrides: Partial<DrugClassDirectoryEntry> = {},
): DrugClassDirectoryEntry {
  return { id, name, geneCount: 2, pathogenCount: 1, plasmidBorneCount: 0, ...overrides }
}

const CARBAPENEM = makeAntibiotic('drug_carbapenem', 'carbapenem', {
  geneCount: 12,
  pathogenCount: 8,
})
const CEPHALOSPORIN = makeAntibiotic('drug_cephalosporin', 'cephalosporin', {
  geneCount: 12,
  pathogenCount: 10,
})
const MONOBACTAM = makeAntibiotic('drug_monobactam', 'monobactam', {
  geneCount: 3,
  pathogenCount: 2,
})
const EMPTY = makeAntibiotic('drug_empty', 'empty class', { geneCount: 0, pathogenCount: 0 })

function focusQuery(...antibiotics: DrugClassDirectoryEntry[]): ActiveQuery {
  return {
    type: 'drugClasses',
    drugClassIds: antibiotics.map((antibiotic) => antibiotic.id),
    drugClassNames: antibiotics.map((antibiotic) => antibiotic.name),
  }
}

function sceneFromAntibiotics(...antibiotics: DrugClassDirectoryEntry[]): Map<string, GraphNode> {
  return new Map(
    antibiotics.map((antibiotic) => [
      antibiotic.id,
      {
        id: antibiotic.id,
        label: 'DrugClass',
        properties: { name: antibiotic.name },
      },
    ]),
  )
}

function makeProps(
  overrides: Partial<AntibioticExplorerPanelProps> = {},
): AntibioticExplorerPanelProps {
  const activeQuery = overrides.activeQuery ?? { type: 'preset', presetId: 'superbug-hubs' }
  return {
    filters: makeDefaultFilters(),
    disabled: false,
    isQuerying: false,
    activeQuery,
    graphNodes: new Map(),
    onQueryChange: vi.fn(),
    ...overrides,
  }
}

function renderPanel(overrides: Partial<AntibioticExplorerPanelProps> = {}) {
  return renderWithProps(AntibioticExplorerPanel, makeProps(overrides))
}

beforeEach(() => {
  directoryMocks.getDrugClassDirectory.mockReset()
  directoryMocks.getDrugClassDirectory.mockResolvedValue([MONOBACTAM, CEPHALOSPORIN, CARBAPENEM])
})

afterEach(cleanup)

describe('AntibioticExplorerPanel', () => {
  it('loads and ranks antibiotics by connected gene and pathogen counts', async () => {
    const { props } = renderPanel()

    await screen.findByText('cephalosporin')

    expect(directoryMocks.getDrugClassDirectory).toHaveBeenCalledWith(props.filters)
    const names = within(screen.getByRole('list', { name: 'Antibiotics' }))
      .getAllByRole('button')
      .map((button) => button.querySelector('.entity-browser-item-name')?.textContent)
    expect(names).toEqual(['cephalosporin', 'carbapenem', 'monobactam'])
    expect(screen.getByText('12 genes · 10 pathogens')).toBeDefined()
  })

  it('filters by name and keeps zero-pathway classes selectable', async () => {
    directoryMocks.getDrugClassDirectory.mockResolvedValue([EMPTY, CARBAPENEM])
    const user = userEvent.setup()
    const { props } = renderPanel()
    await screen.findByText('empty class')

    await user.type(screen.getByRole('textbox', { name: 'Filter antibiotics' }), 'empty')
    expect(screen.queryByText('carbapenem')).toBeNull()
    expect(screen.getByText('1 matching antibiotic')).toBeDefined()
    await user.click(screen.getByRole('button', { name: /empty class/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(EMPTY))
  })

  it('focuses one antibiotic on click', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()

    await user.click(await screen.findByRole('button', { name: /carbapenem/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(CARBAPENEM))
  })

  it('highlights every card in the scene and supports Cmd-click to compare', async () => {
    const { props } = renderPanel({
      activeQuery: focusQuery(CARBAPENEM, MONOBACTAM),
      graphNodes: sceneFromAntibiotics(CARBAPENEM, MONOBACTAM),
    })

    const carbapenem = await screen.findByRole('button', { name: /carbapenem/ })
    const cephalosporin = screen.getByRole('button', { name: /cephalosporin/ })
    expect(carbapenem.getAttribute('aria-pressed')).toBe('true')
    expect(cephalosporin.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(cephalosporin, { metaKey: true })
    expect(props.onQueryChange).toHaveBeenLastCalledWith(
      focusQuery(CARBAPENEM, MONOBACTAM, CEPHALOSPORIN),
    )
  })

  it('adds and removes antibiotics with + Compare while preserving order', async () => {
    const user = userEvent.setup()
    const activeQuery = focusQuery(CARBAPENEM)
    const { props } = renderPanel({
      activeQuery,
      graphNodes: sceneFromAntibiotics(CARBAPENEM),
    })
    await screen.findByText('carbapenem')

    await user.click(screen.getByRole('checkbox', { name: 'Compare monobactam' }))
    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(
      focusQuery(CARBAPENEM, MONOBACTAM),
    )

    cleanup()
    directoryMocks.getDrugClassDirectory.mockResolvedValue([MONOBACTAM, CARBAPENEM])
    const removal = renderPanel({
      activeQuery: focusQuery(CARBAPENEM, MONOBACTAM),
      graphNodes: sceneFromAntibiotics(CARBAPENEM, MONOBACTAM),
    })
    await screen.findByText('carbapenem')
    await user.click(screen.getByRole('checkbox', { name: 'Compare carbapenem' }))
    expect(removal.props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(MONOBACTAM))
  })

  it('derives selection from the scene when a non-antibiotic view is active', async () => {
    renderPanel({
      activeQuery: { type: 'preset', presetId: 'superbug-hubs' },
      graphNodes: sceneFromAntibiotics(CARBAPENEM, MONOBACTAM),
    })

    await screen.findByText('carbapenem')
    expect(screen.queryByText('Comparing 2 antibiotics')).toBeNull()
    expect(
      (screen.getByRole('checkbox', { name: 'Compare carbapenem' }) as HTMLInputElement).checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: 'Compare cephalosporin' }) as HTMLInputElement).checked,
    ).toBe(false)
  })

  it('waits for hydration and reports directory failures', async () => {
    const { props, rerender } = renderPanel({ disabled: true })
    expect(directoryMocks.getDrugClassDirectory).not.toHaveBeenCalled()
    expect(screen.getByText('Loading antibiotics…')).toBeDefined()

    rerender(<AntibioticExplorerPanel {...props} disabled={false} />)
    expect(await screen.findByText('carbapenem')).toBeDefined()

    cleanup()
    directoryMocks.getDrugClassDirectory.mockRejectedValue(new Error('database offline'))
    renderPanel()
    expect(await screen.findByText(/Unable to load antibiotics: database offline/)).toBeDefined()
  })
})
