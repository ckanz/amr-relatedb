// @vitest-environment jsdom
import '../../test/setupDom'

import { StaticPictureWrapper } from '@neo4j-nvl/react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAtlasCardGraph, type AtlasHubSummary } from '../../db/atlasQueries'
import { PLASMID_HARBORS_COLOR } from '../../graph/nvlStyling'
import { makeDefaultFilters } from '../../test/componentTestUtils'
import type { GraphData, QueryFilters } from '../../types/amr'
import { AtlasCard } from '../AtlasCard'

vi.mock('../../db/atlasQueries', () => ({
  getAtlasCardGraph: vi.fn(),
}))

vi.mock('@neo4j-nvl/react', () => ({
  StaticPictureWrapper: vi.fn(() => null),
}))

const FILTERS: QueryFilters = makeDefaultFilters()

const SUMMARY: AtlasHubSummary = {
  id: 'path_klebsiella_pneumoniae',
  name: 'Klebsiella pneumoniae',
  label: 'Pathogen',
  isPriority: true,
  geneCount: 128,
  plasmidBorneCount: 47,
  plasmidSharePct: 36.7,
}

const GRAPH: GraphData = {
  nodes: [
    {
      id: SUMMARY.id,
      label: 'Pathogen',
      properties: { name: SUMMARY.name, isPriority: true },
    },
    {
      id: 'gene_kpc',
      label: 'ResistanceGene',
      properties: { name: 'KPC' },
    },
  ],
  rels: [
    {
      id: 'harbors_kpc',
      from: SUMMARY.id,
      to: 'gene_kpc',
      type: 'HARBORS',
      properties: { perfectPlasmidPct: 80 },
    },
  ],
}

afterEach(cleanup)

beforeEach(() => {
  vi.mocked(getAtlasCardGraph).mockReset().mockResolvedValue(GRAPH)
  vi.mocked(StaticPictureWrapper).mockReset().mockImplementation(() => (
    <div data-testid="atlas-card-graph" />
  ))
})

describe('AtlasCard', () => {
  it('loads and renders a compact force-directed graph fingerprint without WebGL', async () => {
    const onSelectHub = vi.fn()
    render(<AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={onSelectHub} />)

    await screen.findByTestId('atlas-card-graph')

    expect(getAtlasCardGraph).toHaveBeenCalledTimes(1)
    expect(getAtlasCardGraph).toHaveBeenCalledWith(
      SUMMARY.id,
      SUMMARY.label,
      FILTERS,
      30,
    )

    const previewProps = vi.mocked(StaticPictureWrapper).mock.calls[0]?.[0]
    expect(previewProps).toBeDefined()
    expect(previewProps?.nodes).toHaveLength(2)
    expect(previewProps?.rels).toHaveLength(1)
    expect(previewProps?.nodes.every((node) => !('caption' in node))).toBe(true)
    expect(previewProps?.rels.every((rel) => !('caption' in rel))).toBe(true)
    expect(previewProps?.rels[0]?.color).toBe(PLASMID_HARBORS_COLOR)
    expect(previewProps).toMatchObject({
      width: 480,
      height: 300,
      format: 'png',
      nvlOptions: {
        layout: 'forceDirected',
        renderer: 'canvas',
        disableWebGL: true,
        disableWebWorkers: true,
        disableTelemetry: true,
      },
    })
  })

  it('renders a full 24-card page without creating any WebGL contexts', async () => {
    // Regression guard for the browser WebGL context limit: every card on a full page must
    // request CPU rendering, and mounting them must not touch any WebGL canvas context.
    const contextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null)

    const onSelectHub = vi.fn()
    render(
      <>
        {Array.from({ length: 24 }, (_, index) => (
          <AtlasCard
            key={index}
            summary={{ ...SUMMARY, id: `path_${index}`, name: `Hub ${index}` }}
            filters={FILTERS}
            onSelectHub={onSelectHub}
          />
        ))}
      </>,
    )

    await waitFor(() =>
      expect(screen.getAllByTestId('atlas-card-graph')).toHaveLength(24),
    )

    const calls = vi.mocked(StaticPictureWrapper).mock.calls
    expect(calls).toHaveLength(24)
    for (const [props] of calls) {
      expect(props?.nvlOptions).toMatchObject({
        renderer: 'canvas',
        disableWebGL: true,
      })
    }
    const requestedContexts = contextSpy.mock.calls.map(([type]) => type)
    expect(requestedContexts.filter((type) => type === 'webgl' || type === 'webgl2')).toEqual([])

    contextSpy.mockRestore()
  })

  it('shows the hub name, color-coded dimension, priority tag, and clinical metrics', async () => {
    render(<AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={vi.fn()} />)

    expect(screen.getByText(SUMMARY.name)).toBeDefined()
    expect(screen.getByText('Pathogen')).toBeDefined()
    expect(screen.getByText('Priority')).toBeDefined()
    expect(screen.getByText('128 genes · 47 plasmid-borne (36.7%)')).toBeDefined()
    await screen.findByTestId('atlas-card-graph')
  })

  it('omits the priority tag for non-priority and non-pathogen hubs', async () => {
    const summary: AtlasHubSummary = {
      ...SUMMARY,
      name: 'Carbapenem',
      label: 'DrugClass',
      isPriority: false,
      geneCount: 1,
      plasmidBorneCount: 0,
      plasmidSharePct: 0,
    }
    render(<AtlasCard summary={summary} filters={FILTERS} onSelectHub={vi.fn()} />)

    expect(screen.getByText('DrugClass')).toBeDefined()
    expect(screen.queryByText('Priority')).toBeNull()
    expect(screen.getByText('1 gene · 0 plasmid-borne (0.0%)')).toBeDefined()
    await screen.findByTestId('atlas-card-graph')
  })

  it('shows a skeleton while the graph query is in flight', () => {
    vi.mocked(getAtlasCardGraph).mockReturnValue(new Promise(() => {}))
    render(<AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={vi.fn()} />)

    expect(screen.getByRole('status', { name: 'Loading graph preview' })).toBeDefined()
    expect(screen.queryByTestId('atlas-card-graph')).toBeNull()
  })

  it('shows an inline query error and remains activatable', async () => {
    const user = userEvent.setup()
    const onSelectHub = vi.fn()
    vi.mocked(getAtlasCardGraph).mockRejectedValue(new Error('Relate unavailable'))
    render(<AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={onSelectHub} />)

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Graph preview unavailable: Relate unavailable',
    )

    const card = screen.getByRole('button', { name: `Open ${SUMMARY.name} in Canvas` })
    await user.click(card)
    expect(onSelectHub).toHaveBeenCalledTimes(1)
    expect(onSelectHub).toHaveBeenCalledWith(SUMMARY)
  })

  it('replaces an empty thumbnail with the filter-specific empty message and remains activatable', async () => {
    const user = userEvent.setup()
    const onSelectHub = vi.fn()
    vi.mocked(getAtlasCardGraph).mockResolvedValue({ nodes: GRAPH.nodes.slice(0, 1), rels: [] })
    render(<AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={onSelectHub} />)

    expect(
      await screen.findByText('No matching relationships for current filters'),
    ).toBeDefined()
    expect(screen.queryByTestId('atlas-card-graph')).toBeNull()

    await user.click(screen.getByRole('button', { name: `Open ${SUMMARY.name} in Canvas` }))
    expect(onSelectHub).toHaveBeenCalledTimes(1)
  })

  it('is a native button and calls onSelectHub exactly once per click', async () => {
    const user = userEvent.setup()
    const onSelectHub = vi.fn()
    render(<AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={onSelectHub} />)

    const card = screen.getByRole('button', { name: `Open ${SUMMARY.name} in Canvas` })
    expect(card.tagName).toBe('BUTTON')
    expect(card.getAttribute('type')).toBe('button')

    await user.click(card)
    expect(onSelectHub).toHaveBeenCalledTimes(1)
    expect(onSelectHub).toHaveBeenCalledWith(SUMMARY)
  })

  it('activates exactly once for each native Enter and Space key press', async () => {
    const user = userEvent.setup()
    const onSelectHub = vi.fn()
    render(<AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={onSelectHub} />)

    const card = screen.getByRole('button', { name: `Open ${SUMMARY.name} in Canvas` })
    card.focus()
    await user.keyboard('{Enter}')
    expect(onSelectHub).toHaveBeenCalledTimes(1)

    await user.keyboard(' ')
    expect(onSelectHub).toHaveBeenCalledTimes(2)
    expect(onSelectHub).toHaveBeenNthCalledWith(1, SUMMARY)
    expect(onSelectHub).toHaveBeenNthCalledWith(2, SUMMARY)
  })

  it('does not re-query for an equal filter object but does query changed filters', async () => {
    const onSelectHub = vi.fn()
    const { rerender } = render(
      <AtlasCard summary={SUMMARY} filters={FILTERS} onSelectHub={onSelectHub} />,
    )
    await screen.findByTestId('atlas-card-graph')

    rerender(
      <AtlasCard summary={SUMMARY} filters={{ ...FILTERS }} onSelectHub={onSelectHub} />,
    )
    expect(getAtlasCardGraph).toHaveBeenCalledTimes(1)

    const changedFilters = { ...FILTERS, minPrevalence: 5 }
    rerender(
      <AtlasCard summary={SUMMARY} filters={changedFilters} onSelectHub={onSelectHub} />,
    )
    await screen.findByTestId('atlas-card-graph')
    expect(getAtlasCardGraph).toHaveBeenCalledTimes(2)
    expect(getAtlasCardGraph).toHaveBeenLastCalledWith(
      SUMMARY.id,
      SUMMARY.label,
      changedFilters,
      30,
    )
  })
})
