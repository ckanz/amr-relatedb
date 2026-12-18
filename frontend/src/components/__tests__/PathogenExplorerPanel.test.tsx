// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtlasHubSummary } from '../../db/directoryQueries'
import type { ActiveQuery } from '../../queryPresets'
import { makeDefaultFilters, renderWithProps } from '../../test/componentTestUtils'
import type { GraphNode } from '../../types/amr'
import { PathogenExplorerPanel, type PathogenExplorerPanelProps } from '../PathogenExplorerPanel'

const atlasQueryMocks = vi.hoisted(() => ({
  getAtlasHubSummaries: vi.fn(),
}))

vi.mock('../../db/directoryQueries', () => atlasQueryMocks)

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

function sceneFromQuery(query: ActiveQuery | null): Map<string, GraphNode> {
  if (query?.type !== 'pathogens') {
    return new Map()
  }
  return new Map(
    query.pathogenIds.map((id, index) => [
      id,
      {
        id,
        label: 'Pathogen',
        properties: { name: query.pathogenNames[index] ?? id },
      },
    ]),
  )
}

function sceneFromPathogens(...pathogens: AtlasHubSummary[]): Map<string, GraphNode> {
  return new Map(
    pathogens.map((pathogen) => [
      pathogen.id,
      {
        id: pathogen.id,
        label: 'Pathogen',
        properties: { name: pathogen.name },
      },
    ]),
  )
}

function makeProps(
  overrides: Partial<PathogenExplorerPanelProps> = {},
): PathogenExplorerPanelProps {
  const activeQuery = overrides.activeQuery ?? { type: 'preset', presetId: 'superbug-hubs' }
  return {
    filters: makeDefaultFilters(),
    disabled: false,
    isQuerying: false,
    activeQuery,
    graphNodes: sceneFromQuery(activeQuery),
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

  it('shows a dark red dot for priority pathogens and a light red dot for the rest', async () => {
    renderPanel()

    const klebsiella = (await screen.findByText('Klebsiella pneumoniae')).closest('button')!
    const priorityDot = within(klebsiella).getByRole('img', { name: 'Priority pathogen' })
    expect(priorityDot).toBeDefined()
    expect(within(klebsiella).getByTitle('Priority pathogen')).toBeDefined()
    expect((priorityDot as HTMLElement).style.backgroundColor).toBe('rgb(229, 57, 53)')
    expect(within(klebsiella).getByText('12 genes · 4 spreadable')).toBeDefined()

    const ecoli = screen.getByText('Escherichia coli').closest('button')!
    const nonPriorityDot = within(ecoli).getByRole('img', { name: 'Non-priority pathogen' })
    expect(nonPriorityDot).toBeDefined()
    expect(within(ecoli).getByTitle('Non-priority pathogen')).toBeDefined()
    expect((nonPriorityDot as HTMLElement).style.backgroundColor).toBe('rgb(239, 154, 154)')
    expect(within(ecoli).getByText('30 genes · 1 spreadable')).toBeDefined()
  })

  it('places the compare tick underneath the pathogen card', async () => {
    renderPanel()

    const focusButton = await screen.findByRole('button', { name: /Klebsiella pneumoniae/ })
    const row = focusButton.closest<HTMLElement>('li.pathogen-row')!
    expect(row).toBeDefined()
    const toggle = within(row).getByRole('checkbox', { name: 'Compare Klebsiella pneumoniae' })
    // The tick is a sibling that follows the card, not part of the card itself.
    expect(focusButton.contains(toggle)).toBe(false)
    expect(focusButton.nextElementSibling).toBe(toggle.closest('label'))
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

  it('can show only selected pathogens for easy untoggling', async () => {
    const user = userEvent.setup()
    renderPanel({ activeQuery: focusQuery(KLEBSIELLA, ECOLI) })
    await screen.findByText('Klebsiella pneumoniae')

    await user.click(screen.getByRole('checkbox', { name: 'Show selected pathogens only' }))

    expect(screen.getByText('Klebsiella pneumoniae')).toBeDefined()
    expect(screen.getByText('Escherichia coli')).toBeDefined()
    expect(screen.queryByText('Pseudomonas aeruginosa')).toBeNull()
    expect(screen.getByText('2 matching pathogens')).toBeDefined()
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

  it('marks every card in the scene as current and supports Ctrl-click to compare', async () => {
    const { props } = renderPanel({
      activeQuery: focusQuery(KLEBSIELLA, ECOLI),
      graphNodes: sceneFromPathogens(KLEBSIELLA, ECOLI),
    })

    const klebsiella = await screen.findByRole('button', { name: /Klebsiella pneumoniae/ })
    const pseudomonas = screen.getByRole('button', { name: /Pseudomonas aeruginosa/ })
    expect(klebsiella.getAttribute('aria-current')).toBe('true')
    expect(pseudomonas.getAttribute('aria-current')).toBeNull()

    fireEvent.keyDown(window, { key: 'Control', ctrlKey: true })
    expect(pseudomonas.getAttribute('data-modifier')).toBe('true')
    fireEvent.keyUp(window, { key: 'Control', ctrlKey: false })
    expect(pseudomonas.getAttribute('data-modifier')).toBeNull()

    fireEvent.click(pseudomonas, { ctrlKey: true })
    expect(props.onQueryChange).toHaveBeenLastCalledWith(
      focusQuery(KLEBSIELLA, ECOLI, PSEUDOMONAS),
    )
  })

  it('adds a pathogen to the comparison with + Compare, preserving order', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(KLEBSIELLA) })

    await user.click(await screen.findByRole('checkbox', { name: 'Compare Escherichia coli' }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(KLEBSIELLA, ECOLI))
  })

  it('locks compare toggles until a pending comparison settles', async () => {
    const user = userEvent.setup()
    const { props, rerender } = renderPanel({ activeQuery: focusQuery(KLEBSIELLA) })
    await screen.findByText('Klebsiella pneumoniae')

    await user.click(screen.getByRole('checkbox', { name: 'Compare Escherichia coli' }))
    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(KLEBSIELLA, ECOLI))

    rerender(
      <PathogenExplorerPanel
        {...props}
        activeQuery={focusQuery(KLEBSIELLA, ECOLI)}
        isQuerying
      />,
    )

    const pendingAddition = screen.getByRole('checkbox', {
      name: 'Compare Escherichia coli',
    }) as HTMLInputElement
    const otherToggle = screen.getByRole('checkbox', {
      name: 'Compare Pseudomonas aeruginosa',
    }) as HTMLInputElement
    expect(pendingAddition.checked).toBe(false)
    expect(pendingAddition.disabled).toBe(true)
    expect(otherToggle.disabled).toBe(true)
    await user.click(otherToggle)
    expect(props.onQueryChange).toHaveBeenCalledOnce()

    rerender(
      <PathogenExplorerPanel
        {...props}
        activeQuery={focusQuery(KLEBSIELLA, ECOLI)}
        graphNodes={sceneFromPathogens(KLEBSIELLA, ECOLI)}
        isQuerying={false}
      />,
    )

    expect(
      (screen.getByRole('checkbox', { name: 'Compare Escherichia coli' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: 'Compare Pseudomonas aeruginosa' }) as HTMLInputElement)
        .disabled,
    ).toBe(false)
  })

  it('starts a comparison from a non-pathogen view', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel()

    await user.click(await screen.findByRole('checkbox', { name: 'Compare Escherichia coli' }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(ECOLI))
  })

  it('shows only the comparison count and untoggles from the pathogen list', async () => {
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(KLEBSIELLA, ECOLI, PSEUDOMONAS) })
    await screen.findByText('Klebsiella pneumoniae')

    // The focus summary now lives in the graph legend, not the sidebar.
    expect(screen.queryByText('Comparing 3 pathogens')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear to 1' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Pathogens in view' })).toBeNull()

    await user.click(screen.getByRole('checkbox', { name: 'Compare Escherichia coli' }))

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(KLEBSIELLA, PSEUDOMONAS))
  })

  it('offers neither Clear to 1 nor removal for a single focused pathogen', async () => {
    renderPanel({ activeQuery: focusQuery(KLEBSIELLA) })
    await screen.findByText('Klebsiella pneumoniae')

    expect(screen.queryByText('Focused on 1 pathogen')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear to 1' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove .* from comparison/ })).toBeNull()
    const own = screen.getByRole('checkbox', {
      name: 'Compare Klebsiella pneumoniae',
    }) as HTMLInputElement
    expect(own.checked).toBe(true)
    expect(own.disabled).toBe(true)
  })

  it('keeps adding pathogens past six comparisons with no cap', async () => {
    const six = [KLEBSIELLA, ECOLI, PSEUDOMONAS, ...EXTRA.slice(0, 3)]
    atlasQueryMocks.getAtlasHubSummaries.mockResolvedValue([...six, EXTRA[3], EXTRA[4]])
    const user = userEvent.setup()
    const { props } = renderPanel({ activeQuery: focusQuery(...six) })

    const seventh = (await screen.findByRole('checkbox', {
      name: `Compare ${EXTRA[3].name}`,
    })) as HTMLInputElement
    expect(seventh.disabled).toBe(false)
    expect(screen.queryByText(/limit reached/)).toBeNull()

    await user.click(seventh)

    expect(props.onQueryChange).toHaveBeenCalledExactlyOnceWith(focusQuery(...six, EXTRA[3]))
  })

  it('derives ticks from the scene when it clears or a Quick view changes', async () => {
    const { props, rerender } = renderPanel({
      activeQuery: { type: 'preset', presetId: 'superbug-hubs' },
      graphNodes: sceneFromPathogens(KLEBSIELLA, ECOLI),
    })
    await screen.findByText('Klebsiella pneumoniae')

    expect(
      (screen.getByRole('checkbox', { name: 'Compare Klebsiella pneumoniae' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: 'Compare Escherichia coli' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    rerender(<PathogenExplorerPanel {...props} graphNodes={new Map()} />)

    for (const checkbox of screen.getAllByRole('checkbox', { name: /^Compare / })) {
      expect((checkbox as HTMLInputElement).checked).toBe(false)
    }

    rerender(
      <PathogenExplorerPanel
        {...props}
        activeQuery={{ type: 'preset', presetId: 'superbug-hubs' }}
        graphNodes={sceneFromPathogens(ECOLI)}
      />,
    )

    expect(
      (screen.getByRole('checkbox', { name: 'Compare Escherichia coli' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: 'Compare Klebsiella pneumoniae' }) as HTMLInputElement)
        .checked,
    ).toBe(false)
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
    for (const control of screen.getAllByRole('checkbox')) {
      expect((control as HTMLInputElement).disabled).toBe(true)
    }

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
