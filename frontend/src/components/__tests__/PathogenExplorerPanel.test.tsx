// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtlasHubSummary } from '../../db/atlasQueries'
import { MAX_PINNED_PATHOGENS } from '../../graph/pathogenAnchors'
import type { ActiveQuery } from '../../queryPresets'
import { makeDefaultFilters, renderWithProps } from '../../test/componentTestUtils'
import { PathogenExplorerPanel, type PathogenExplorerPanelProps } from '../PathogenExplorerPanel'

const atlasQueryMocks = vi.hoisted(() => ({
  getAtlasHubSummaries: vi.fn(),
}))

vi.mock('../../db/atlasQueries', () => atlasQueryMocks)

function makePathogen(
  id: string,
  name: string,
  overrides: Partial<AtlasHubSummary> = {},
): AtlasHubSummary {
  return {
    id,
    name,
    label: 'Pathogen',
    isPriority: false,
    geneCount: 5,
    plasmidBorneCount: 1,
    plasmidSharePct: 20,
    ...overrides,
  }
}

const KLEBSIELLA = makePathogen('path_klebsiella', 'Klebsiella pneumoniae', {
  isPriority: true,
  geneCount: 12,
  plasmidBorneCount: 4,
})
const ECOLI = makePathogen('path_ecoli', 'Escherichia coli', { geneCount: 30 })
const PSEUDOMONAS = makePathogen('path_pseudomonas', 'Pseudomonas aeruginosa', {
  isPriority: true,
  geneCount: 3,
})
const STRICT_ZERO = makePathogen('path_zero', 'Zeroella strictii', { geneCount: 0 })
const EXTRA = Array.from({ length: 5 }, (_, index) =>
  makePathogen(`path_extra_${index}`, `Extra bacterium ${index}`, { geneCount: 1 }),
)

function focusQuery(...pathogens: AtlasHubSummary[]): ActiveQuery {
  return {
    type: 'pathogens',
    pathogenIds: pathogens.map((pathogen) => pathogen.id),
    pathogenNames: pathogens.map((pathogen) => pathogen.name),
  }
}

function makeProps(
  overrides: Partial<PathogenExplorerPanelProps> = {},
): PathogenExplorerPanelProps {
  return {
    filters: makeDefaultFilters(),
    disabled: false,
    activeQuery: { type: 'preset', presetId: 'superbug-hubs' },
    onQueryChange: vi.fn(),
    ...overrides,
  }
}

function renderPanel(overrides: Partial<PathogenExplorerPanelProps> = {}) {
  return renderWithProps(PathogenExplorerPanel, makeProps(overrides))
}

beforeEach(() => {
  atlasQueryMocks.getAtlasHubSummaries.mockReset()
  atlasQueryMocks.getAtlasHubSummaries.mockResolvedValue([ECOLI, PSEUDOMONAS, KLEBSIELLA])
})

afterEach(cleanup)

describe('PathogenExplorerPanel', () => {
  it('loads pathogens with the current filters, priority first then by gene count', async () => {
    const { props } = renderPanel()

    await screen.findByText('Klebsiella pneumoniae')

    expect(atlasQueryMocks.getAtlasHubSummaries).toHaveBeenCalledWith('Pathogen', props.filters)
    const names = within(screen.getByRole('list', { name: 'Pathogens' }))
      .getAllByRole('button')
      .map((button) => button.querySelector('.entity-browser-item-name')?.textContent)
    expect(names).toEqual(['Klebsiella pneumoniae', 'Pseudomonas aeruginosa', 'Escherichia coli'])
  })

  it('shows a compact metadata line with a priority indicator per pathogen', async () => {
    renderPanel()

    const klebsiella = (await screen.findByText('Klebsiella pneumoniae')).closest('button')!
    expect(within(klebsiella).getByRole('img', { name: 'Priority pathogen' })).toBeDefined()
    expect(within(klebsiella).getByTitle('Priority pathogen')).toBeDefined()
    expect(within(klebsiella).getByText('12 genes · 4 spreadable')).toBeDefined()

    const ecoli = screen.getByText('Escherichia coli').closest('button')!
    expect(within(ecoli).queryByRole('img', { name: 'Priority pathogen' })).toBeNull()
    expect(within(ecoli).queryByTitle('Priority pathogen')).toBeNull()
    expect(within(ecoli).getByText('30 genes · 1 spreadable')).toBeDefined()
  })

  it('keeps the focus button and compare toggle on one inline row', async () => {
    renderPanel()

    const focusButton = await screen.findByRole('button', { name: /Klebsiella pneumoniae/ })
    const row = focusButton.closest<HTMLElement>('li.pathogen-row')!
    expect(row).toBeDefined()
    expect(within(row).getByRole('checkbox', { name: 'Compare Klebsiella pneumoniae' })).toBeDefined()
  })

  it('keeps pathogens with no matching genes selectable at strict thresholds', async () => {
    atlasQueryMocks.getAtlasHubSummaries.mockResolvedValue([STRICT_ZERO])
    const user = userEvent.setup()
    const { props } = renderPanel()

    await user.click(await screen.findByRole('button', { name: /Zeroella strictii/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(STRICT_ZERO))
  })

  it('filters by name', async () => {
    const user = userEvent.setup()
    renderPanel()
    await screen.findByText('Klebsiella pneumoniae')

    await user.type(screen.getByRole('textbox', { name: 'Filter pathogens' }), 'coli')

    expect(screen.queryByText('Klebsiella pneumoniae')).toBeNull()
    expect(screen.getByText('Escherichia coli')).toBeDefined()
    expect(screen.getByText('1 matching pathogen')).toBeDefined()

    await user.type(screen.getByRole('textbox', { name: 'Filter pathogens' }), 'zzz')
    expect(screen.getByText('No matching pathogens.')).toBeDefined()
  })

  it('focuses a single pathogen on click', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()

    await user.click(await screen.findByRole('button', { name: /Klebsiella pneumoniae/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(KLEBSIELLA))
  })

  it('replaces a comparison with one pathogen when a row is clicked', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(KLEBSIELLA, ECOLI) })

    await user.click(await screen.findByRole('button', { name: /Pseudomonas aeruginosa/ }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(PSEUDOMONAS))
  })

  it('adds a pathogen to the comparison with + Compare, preserving order', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(KLEBSIELLA) })

    await user.click(await screen.findByRole('checkbox', { name: 'Compare Escherichia coli' }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(KLEBSIELLA, ECOLI))
  })

  it('starts a comparison from a non-pathogen view', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()

    await user.click(await screen.findByRole('checkbox', { name: 'Compare Escherichia coli' }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(ECOLI))
  })

  it('shows the selected tray and removes a pathogen from the comparison', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(KLEBSIELLA, ECOLI, PSEUDOMONAS) })
    await screen.findByText('Klebsiella pneumoniae')

    const chips = within(screen.getByRole('list', { name: 'Pathogens in view' }))
    expect(chips.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText('Comparing 3 of 6 pathogens')).toBeDefined()

    await user.click(
      screen.getByRole('button', { name: 'Remove Escherichia coli from comparison' }),
    )

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(KLEBSIELLA, PSEUDOMONAS))
  })

  it('clears a comparison back to its first pathogen', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(ECOLI, KLEBSIELLA) })
    await screen.findByText('Klebsiella pneumoniae')

    await user.click(screen.getByRole('button', { name: 'Clear to 1' }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(ECOLI))
  })

  it('offers neither Clear to 1 nor removal for a single focused pathogen', async () => {
    renderPanel({ activeQuery: focusQuery(KLEBSIELLA) })
    await screen.findByText('Klebsiella pneumoniae')

    expect(screen.getByText('Focused on 1 pathogen')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Clear to 1' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove .* from comparison/ })).toBeNull()
    const own = screen.getByRole('checkbox', {
      name: 'Compare Klebsiella pneumoniae',
    }) as HTMLInputElement
    expect(own.checked).toBe(true)
    expect(own.disabled).toBe(true)
  })

  it(`enforces the ${MAX_PINNED_PATHOGENS}-pathogen comparison cap`, async () => {
    const six = [KLEBSIELLA, ECOLI, PSEUDOMONAS, ...EXTRA.slice(0, 3)]
    atlasQueryMocks.getAtlasHubSummaries.mockResolvedValue([...six, EXTRA[3]])
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(...six) })

    const blocked = (await screen.findByRole('checkbox', {
      name: `Compare ${EXTRA[3].name}`,
    })) as HTMLInputElement
    expect(blocked.disabled).toBe(true)
    expect(screen.getByText(/6-pathogen comparison limit reached/)).toBeDefined()
    expect(screen.getByText('Comparing 6 of 6 pathogens')).toBeDefined()

    await user.click(blocked)
    expect(props.onQueryChange).not.toHaveBeenCalled()

    const selected = screen.getByRole('checkbox', {
      name: `Compare ${ECOLI.name}`,
    }) as HTMLInputElement
    expect(selected.disabled).toBe(false)
  })

  it('waits for the database before loading and disables controls until then', async () => {
    const { props, rerender } = renderPanel({
      disabled: true,
      activeQuery: focusQuery(KLEBSIELLA, ECOLI),
    })

    expect(atlasQueryMocks.getAtlasHubSummaries).not.toHaveBeenCalled()
    expect(screen.getByText('Loading pathogens…')).toBeDefined()
    expect(screen.queryByText('No matching pathogens.')).toBeNull()
    expect(
      (screen.getByRole('textbox', { name: 'Filter pathogens' }) as HTMLInputElement).disabled,
    ).toBe(true)
    expect((screen.getByRole('button', { name: 'Clear to 1' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    expect(
      (
        screen.getByRole('button', {
          name: 'Remove Escherichia coli from comparison',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)

    rerender(<PathogenExplorerPanel {...props} disabled={false} />)

    expect(await screen.findByRole('button', { name: /Klebsiella pneumoniae/ })).toBeDefined()
    expect(atlasQueryMocks.getAtlasHubSummaries).toHaveBeenCalledWith('Pathogen', props.filters)
    for (const control of screen.getAllByRole('checkbox')) {
      expect((control as HTMLInputElement).disabled).toBe(false)
    }
  })

  it('reports load failures', async () => {
    atlasQueryMocks.getAtlasHubSummaries.mockRejectedValue(new Error('database offline'))
    renderPanel()

    expect(await screen.findByText(/Unable to load pathogens: database offline/)).toBeDefined()
  })
})
