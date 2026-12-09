// @vitest-environment jsdom
import '../../test/setupDom'

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StaticPictureWrapper } from '@neo4j-nvl/react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLASMID_HARBORS_COLOR } from '../../graph/nvlStyling'
import {
  computeTooltipPlacement,
  getOneHopContext,
} from '../../graph/nodeHover'
import { makeDefaultFilters } from '../../test/componentTestUtils'
import { LABEL_COLORS, type GraphNode, type GraphRel, type NodeLabel } from '../../types/amr'
import { NodeHoverTooltip, type NodeHoverTooltipProps } from '../graph/NodeHoverTooltip'

vi.mock('@neo4j-nvl/react', () => ({
  StaticPictureWrapper: vi.fn(() => null),
}))

function makeNode(id: string, label: NodeLabel, name: string): GraphNode {
  return { id, label, properties: { name } }
}

function makeRel(id: string, type: string, from: string, to: string, properties: Record<string, unknown> = {}): GraphRel {
  return { id, type, from, to, properties }
}

const VISIBLE_NODES = new Map<string, GraphNode>([
  ['gene-1', makeNode('gene-1', 'ResistanceGene', 'KPC')],
  ['pathogen-1', makeNode('pathogen-1', 'Pathogen', 'Klebsiella pneumoniae')],
  ['pathogen-2', makeNode('pathogen-2', 'Pathogen', 'Escherichia coli')],
  ['drug-1', makeNode('drug-1', 'DrugClass', 'Carbapenem')],
])

const RELATIONSHIPS = new Map<string, GraphRel>([
  ['harbors-1', makeRel('harbors-1', 'HARBORS', 'pathogen-1', 'gene-1', {
    perfectPct: 30,
    perfectPlasmidPct: 10,
    strictVariantPct: 60,
    strictVariantPlasmidPct: 0,
  })],
  ['harbors-2', makeRel('harbors-2', 'HARBORS', 'pathogen-2', 'gene-1', {
    perfectPct: 50,
    perfectPlasmidPct: 0,
  })],
  ['confers-1', makeRel('confers-1', 'CONFERS_RESISTANCE_TO', 'gene-1', 'drug-1')],
  // Touches the hovered gene but ends at a node hidden by the current layers: excluded.
  ['harbors-hidden', makeRel('harbors-hidden', 'HARBORS', 'pathogen-1', 'gene-hidden', {
    perfectPct: 99,
    perfectPlasmidPct: 90,
  })],
  // Unrelated to the hovered gene: excluded.
  ['confers-2', makeRel('confers-2', 'CONFERS_RESISTANCE_TO', 'gene-2', 'drug-2')],
])

function makeProps(overrides: Partial<NodeHoverTooltipProps> = {}): NodeHoverTooltipProps {
  return {
    node: VISIBLE_NODES.get('gene-1') as GraphNode,
    nodes: VISIBLE_NODES,
    relationships: RELATIONSHIPS,
    filters: makeDefaultFilters(),
    pointerX: 100,
    pointerY: 120,
    ...overrides,
  }
}

function previewProps(index = 0) {
  const props = vi.mocked(StaticPictureWrapper).mock.calls[index]?.[0]
  if (props === undefined) {
    throw new Error(`StaticPictureWrapper call ${index} was not made`)
  }
  return props
}

afterEach(cleanup)

beforeEach(() => {
  vi.mocked(StaticPictureWrapper).mockClear()
})

describe('getOneHopContext', () => {
  it('collects only the hovered node, its visible 1-hop neighbors, and connecting rels', () => {
    const context = getOneHopContext(
      VISIBLE_NODES.get('gene-1') as GraphNode,
      VISIBLE_NODES,
      RELATIONSHIPS,
      makeDefaultFilters(),
    )

    expect(context.nodes.map((node) => node.id)).toEqual(['gene-1', 'pathogen-1', 'pathogen-2', 'drug-1'])
    expect(context.rels.map((rel) => rel.id)).toEqual(['harbors-1', 'harbors-2', 'confers-1'])
    expect(context.totalConnections).toBe(3)
    expect([...context.neighborCounts]).toEqual([
      ['Pathogen', 2],
      ['DrugClass', 1],
    ])
  })

  it('summarizes HARBORS prevalence and plasmid-borne counts in the active mode', () => {
    const perfect = getOneHopContext(
      VISIBLE_NODES.get('gene-1') as GraphNode,
      VISIBLE_NODES,
      RELATIONSHIPS,
      makeDefaultFilters(),
    )
    expect(perfect.harborsCount).toBe(2)
    expect(perfect.plasmidBorneCount).toBe(1)
    expect(perfect.avgActivePrevalence).toBe(40)

    const strict = getOneHopContext(
      VISIBLE_NODES.get('gene-1') as GraphNode,
      VISIBLE_NODES,
      RELATIONSHIPS,
      makeDefaultFilters({ includeStrictVariants: true }),
    )
    expect(strict.avgActivePrevalence).toBe(60)
    expect(strict.plasmidBorneCount).toBe(0)
  })

  it('reports an isolated node with no connections', () => {
    const context = getOneHopContext(
      makeNode('lonely', 'Mechanism', 'Efflux'),
      VISIBLE_NODES,
      RELATIONSHIPS,
      makeDefaultFilters(),
    )

    expect(context.totalConnections).toBe(0)
    expect(context.nodes.map((node) => node.id)).toEqual(['lonely'])
    expect(context.rels).toEqual([])
  })
})

describe('computeTooltipPlacement', () => {
  it('anchors the tooltip below and right of the pointer', () => {
    expect(computeTooltipPlacement(10, 10, 1024, 768)).toEqual({ left: 26, top: 26 })
  })

  it('clamps the tooltip inside the viewport near the bottom-right corner', () => {
    expect(computeTooltipPlacement(1020, 764, 1024, 768)).toEqual({ left: 728, top: 528 })
  })

  it('clamps tall content near the bottom-right corner using the measured footprint', () => {
    // Wrapping summary + prevalence line + preview exceed the 232px estimate.
    expect(computeTooltipPlacement(1020, 764, 1024, 768, { width: 288, height: 344 })).toEqual({
      left: 728,
      top: 416,
    })
  })

  it('keeps short and tall content on screen in every corner', () => {
    for (const height of [232, 344]) {
      expect(computeTooltipPlacement(4, 4, 1024, 768, { width: 288, height })).toEqual({
        left: 20,
        top: 20,
      })
      expect(computeTooltipPlacement(1020, 764, 1024, 768, { width: 288, height })).toEqual({
        left: 728,
        top: 768 - height - 8,
      })
      expect(computeTooltipPlacement(4, 764, 1024, 768, { width: 288, height })).toEqual({
        left: 20,
        top: 768 - height - 8,
      })
      expect(computeTooltipPlacement(1020, 4, 1024, 768, { width: 288, height })).toEqual({
        left: 728,
        top: 20,
      })
    }
  })

  it('keeps the tooltip at the viewport margin when it cannot fit', () => {
    expect(computeTooltipPlacement(500, 500, 200, 200)).toEqual({ left: 8, top: 8 })
  })
})

describe('NodeHoverTooltip', () => {
  it('shows the name, color-coded label badge, and a concise connection summary', () => {
    render(<NodeHoverTooltip {...makeProps()} />)

    expect(screen.getByText('KPC')).toBeDefined()
    const badge = screen.getByText('ResistanceGene')
    const [red, green, blue] = LABEL_COLORS.ResistanceGene.match(/\w\w/g) as string[]
    expect(badge.parentElement?.style.backgroundColor.toLowerCase()).toBe(
      `rgb(${parseInt(red, 16)}, ${parseInt(green, 16)}, ${parseInt(blue, 16)})`,
    )
    expect(screen.getByText('3 direct connections')).toBeDefined()
    expect(screen.getByText('2 pathogens · 1 drug class')).toBeDefined()
    expect(
      screen.getByText('Prevalence (perfect-match): 40.0% avg · 1 plasmid-borne'),
    ).toBeDefined()
  })

  it('switches the prevalence line to strict-variant measurements under those filters', () => {
    render(
      <NodeHoverTooltip
        {...makeProps({ filters: makeDefaultFilters({ includeStrictVariants: true }) })}
      />,
    )

    expect(
      screen.getByText('Prevalence (strict-variant): 60.0% avg · 0 plasmid-borne'),
    ).toBeDefined()
  })

  it('omits the prevalence line for labels without HARBORS edges', () => {
    render(<NodeHoverTooltip {...makeProps({ node: VISIBLE_NODES.get('drug-1') as GraphNode })} />)

    expect(screen.getByText('1 direct connection')).toBeDefined()
    expect(screen.getByText('1 resistance gene')).toBeDefined()
    expect(screen.queryByText(/Prevalence/)).toBeNull()
  })

  it('renders only the 1-hop neighborhood with the hovered node highlighted', () => {
    render(<NodeHoverTooltip {...makeProps()} />)

    const props = previewProps()
    expect(props.nodes.map((node) => node.id)).toEqual(['gene-1', 'pathogen-1', 'pathogen-2', 'drug-1'])
    expect(props.rels.map((rel) => rel.id)).toEqual(['harbors-1', 'harbors-2', 'confers-1'])
    expect(props.rels[0]?.color).toBe(PLASMID_HARBORS_COLOR)
    expect(props.nodes.every((node) => !('caption' in node))).toBe(true)

    const hovered = props.nodes[0]
    expect(hovered?.selected).toBe(true)
    expect(hovered?.size).toBeGreaterThan(props.nodes[1]?.size ?? 0)
    expect(props.nodes.slice(1).every((node) => node.selected !== true)).toBe(true)

    expect(props).toMatchObject({
      width: 264,
      height: 132,
      format: 'png',
      nvlOptions: {
        layout: 'forceDirected',
        renderer: 'webgl',
        disableWebWorkers: true,
        disableTelemetry: true,
      },
    })
  })

  it('renders the preview even for an isolated node', () => {
    render(<NodeHoverTooltip {...makeProps({ node: makeNode('lonely', 'Mechanism', 'Efflux') })} />)

    expect(screen.getByText('No direct connections in the current view')).toBeDefined()
    expect(previewProps().nodes).toHaveLength(1)
    expect(previewProps().rels).toHaveLength(0)
  })

  it('positions itself at the clamped pointer position', () => {
    render(<NodeHoverTooltip {...makeProps({ pointerX: 10, pointerY: 10 })} />)

    const tooltip = screen.getByRole('tooltip')
    expect(tooltip.style.left).toBe('26px')
    expect(tooltip.style.top).toBe('26px')

    cleanup()
    render(<NodeHoverTooltip {...makeProps({ pointerX: 1020, pointerY: 764 })} />)

    const clamped = screen.getByRole('tooltip')
    expect(clamped.style.left).toBe('728px')
    expect(clamped.style.top).toBe('528px')
  })

  it('clamps tall content near the bottom-right corner using the measured size', () => {
    // Wrapping summary + prevalence line: the rendered tooltip is 344px tall, not the 232px estimate.
    const measuredRect: DOMRect = {
      width: 288,
      height: 344,
      top: 0,
      left: 0,
      right: 288,
      bottom: 344,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('node-hover-tooltip')
          ? measuredRect
          : ({ width: 0, height: 0, toJSON: () => ({}) } as DOMRect)
      })

    try {
      render(<NodeHoverTooltip {...makeProps({ pointerX: 1020, pointerY: 764 })} />)

      const tooltip = screen.getByRole('tooltip')
      expect(tooltip.style.left).toBe('728px') // 1024 - 288 - 8
      expect(tooltip.style.top).toBe('416px') // 768 - 344 - 8, not the 528px the estimate would clamp to
    } finally {
      spy.mockRestore()
    }
  })

  it('is styled as a non-interactive fixed overlay in canvas.css', () => {
    const canvasCss = readFileSync(resolve(process.cwd(), 'src/styles/canvas.css'), 'utf8')

    expect(canvasCss).toMatch(/\.node-hover-tooltip\s*\{[^}]*position:\s*fixed;/)
    expect(canvasCss).toMatch(/\.node-hover-tooltip\s*\{[^}]*pointer-events:\s*none;/)
    expect(canvasCss).toMatch(/\.node-hover-tooltip-preview\s*\{[^}]*overflow:\s*hidden;/)
  })
})
