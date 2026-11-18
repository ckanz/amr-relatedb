import { useEffect, useMemo, useRef, useState } from 'react'
import type { Node, NvlOptions, Relationship } from '@neo4j-nvl/base'
import { InteractiveNvlWrapper } from '@neo4j-nvl/react'
import { Banner } from '@neo4j-ndl/react'
import { isPlasmidBorne } from '../db/filters'
import type { HarborsPrevalence } from '../db/filters'
import { getSuperbugHubs } from '../db/queries'
import type { GraphStateApi } from '../hooks/useGraphState'
import { LABEL_COLORS, type GraphNode, type GraphRel, type NodeLabel, type QueryFilters } from '../types/amr'

const NON_PRIORITY_PATHOGEN_COLOR = '#EF9A9A'
const DEFAULT_RELATIONSHIP_COLOR = '#90A4AE'
const HARBORS_COLOR = '#607D8B'
const PLASMID_HARBORS_COLOR = '#8E24AA'
const NODE_LABELS: NodeLabel[] = ['Pathogen', 'ResistanceGene', 'DrugClass', 'Mechanism']

interface GraphCanvasProps {
  filters: QueryFilters
  isReady: boolean
  graphState: GraphStateApi
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function toHarborsPrevalence(rel: GraphRel): HarborsPrevalence {
  const { properties } = rel

  return {
    perfectPct: nullableNumber(properties.perfectPct),
    perfectSource: nullableString(properties.perfectSource),
    perfectChromosomePct: nullableNumber(properties.perfectChromosomePct),
    perfectPlasmidPct: nullableNumber(properties.perfectPlasmidPct),
    perfectWgsPct: nullableNumber(properties.perfectWgsPct),
    perfectGenomicIslandPct: nullableNumber(properties.perfectGenomicIslandPct),
    strictVariantPct: nullableNumber(properties.strictVariantPct),
    strictVariantSource: nullableString(properties.strictVariantSource),
    strictVariantChromosomePct: nullableNumber(properties.strictVariantChromosomePct),
    strictVariantPlasmidPct: nullableNumber(properties.strictVariantPlasmidPct),
    strictVariantWgsPct: nullableNumber(properties.strictVariantWgsPct),
    strictVariantGenomicIslandPct: nullableNumber(properties.strictVariantGenomicIslandPct),
  }
}

function toNvlNode(node: GraphNode): Node {
  const name = node.properties.name
  const isNonPriorityPathogen = node.label === 'Pathogen' && node.properties.isPriority === false

  return {
    id: node.id,
    color: isNonPriorityPathogen ? NON_PRIORITY_PATHOGEN_COLOR : LABEL_COLORS[node.label],
    caption: typeof name === 'string' ? name : node.id,
    size: isNonPriorityPathogen ? 18 : 26,
  }
}

function toNvlRelationship(rel: GraphRel, filters: QueryFilters): Relationship {
  const plasmidBorne = rel.type === 'HARBORS' && isPlasmidBorne(toHarborsPrevalence(rel), filters)

  return {
    id: rel.id,
    from: rel.from,
    to: rel.to,
    type: rel.type,
    caption: plasmidBorne ? `${rel.type} (plasmid)` : rel.type,
    color: plasmidBorne
      ? PLASMID_HARBORS_COLOR
      : rel.type === 'HARBORS'
        ? HARBORS_COLOR
        : DEFAULT_RELATIONSHIP_COLOR,
    width: plasmidBorne ? 3 : rel.type === 'HARBORS' ? 2 : 1,
  }
}

function GraphLegend() {
  return (
    <aside className="graph-legend" aria-label="Graph legend">
      <h3>Legend</h3>
      <ul>
        {NODE_LABELS.map((label) => (
          <li key={label}>
            <span className="legend-node-swatch" style={{ backgroundColor: LABEL_COLORS[label] }} />
            <span>{label}</span>
          </li>
        ))}
        <li>
          <span
            className="legend-node-swatch legend-node-swatch-small"
            style={{ backgroundColor: NON_PRIORITY_PATHOGEN_COLOR }}
          />
          <span>Non-priority pathogen (lighter, smaller)</span>
        </li>
        <li>
          <span className="legend-relationship-swatch" style={{ backgroundColor: HARBORS_COLOR }} />
          <span>HARBORS</span>
        </li>
        <li>
          <span
            className="legend-relationship-swatch legend-relationship-swatch-plasmid"
            style={{ backgroundColor: PLASMID_HARBORS_COLOR }}
          />
          <span>HARBORS (plasmid-borne in active mode)</span>
        </li>
      </ul>
    </aside>
  )
}

export function GraphCanvas({ filters, isReady, graphState }: GraphCanvasProps) {
  const { nodes, relationships, replace } = graphState
  const [queryError, setQueryError] = useState<Error | null>(null)
  const loadedReadyCycleRef = useRef(false)
  const filtersRef = useRef(filters)

  useEffect(() => {
    filtersRef.current = filters
  }, [filters])

  useEffect(() => {
    if (!isReady) {
      loadedReadyCycleRef.current = false
      return
    }
    if (loadedReadyCycleRef.current) {
      return
    }

    loadedReadyCycleRef.current = true
    let active = true
    setQueryError(null)

    void getSuperbugHubs(filtersRef.current)
      .then((result) => {
        if (active) {
          replace(result.data)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setQueryError(error instanceof Error ? error : new Error(String(error)))
        }
      })

    return () => {
      active = false
    }
  }, [isReady, replace])

  const nvlNodes = useMemo<Node[]>(() => Array.from(nodes.values(), toNvlNode), [nodes])
  const nvlRelationships = useMemo<Relationship[]>(
    () => Array.from(relationships.values(), (rel) => toNvlRelationship(rel, filters)),
    [filters, relationships],
  )
  const nvlOptions = useMemo<NvlOptions>(
    () => ({
      renderer: nodes.size <= 400 ? 'canvas' : 'webgl',
      disableTelemetry: true,
    }),
    [nodes.size],
  )

  return (
    <section className="graph-canvas" aria-label="AMR graph canvas">
      <div className="graph-nvl-container">
        <InteractiveNvlWrapper
          nodes={nvlNodes}
          rels={nvlRelationships}
          nvlOptions={nvlOptions}
          className="graph-nvl"
        />
      </div>
      <GraphLegend />
      {queryError !== null && (
        <div className="graph-query-error">
          <Banner variant="danger" isAlert>
            Unable to load initial graph: {queryError.message}
          </Banner>
        </div>
      )}
    </section>
  )
}

export default GraphCanvas
