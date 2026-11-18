import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NVL, { type Node, type NvlOptions, type Relationship } from '@neo4j-nvl/base'
import { InteractiveNvlWrapper, type MouseEventCallbacks } from '@neo4j-nvl/react'
import { Banner, FilledButton } from '@neo4j-ndl/react'
import { isPlasmidBorne } from '../db/filters'
import type { HarborsPrevalence } from '../db/filters'
import { expandNodeNeighborhood, getSuperbugHubs } from '../db/queries'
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
  const { nodes, relationships, replace, merge, clear, setSelectedNodeId } = graphState
  const [queryError, setQueryError] = useState<Error | null>(null)
  const [truncationNotice, setTruncationNotice] = useState<string | null>(null)
  const nvlRef = useRef<NVL>(null)
  const loadedReadyCycleRef = useRef(false)
  const filtersRef = useRef(filters)
  const canvasGenerationRef = useRef(0)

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

  const handleNodeDoubleClick = useCallback(
    (node: Node) => {
      const graphNode = nodes.get(node.id)
      if (graphNode === undefined) {
        setQueryError(new Error(`Cannot expand unknown node: ${node.id}`))
        return
      }

      const generation = canvasGenerationRef.current
      setQueryError(null)
      setTruncationNotice(null)

      void expandNodeNeighborhood(graphNode.id, graphNode.label, filters)
        .then((result) => {
          if (canvasGenerationRef.current !== generation) {
            return
          }

          merge(result.data)
          if (result.truncated) {
            const name = graphNode.properties.name
            const displayName = typeof name === 'string' ? name : graphNode.id
            setTruncationNotice(
              `More neighbors exist for ${displayName}. Only the first 50 relationships were added.`,
            )
          }
        })
        .catch((error: unknown) => {
          if (canvasGenerationRef.current === generation) {
            setQueryError(error instanceof Error ? error : new Error(String(error)))
          }
        })
    },
    [filters, merge, nodes],
  )

  const mouseEventCallbacks = useMemo<MouseEventCallbacks>(
    () => ({
      onNodeClick: (node) => setSelectedNodeId(node.id),
      onCanvasClick: () => setSelectedNodeId(null),
      onNodeDoubleClick: handleNodeDoubleClick,
    }),
    [handleNodeDoubleClick, setSelectedNodeId],
  )

  const handleFit = useCallback(() => {
    nvlRef.current?.fit(Array.from(nodes.keys()))
  }, [nodes])

  const handleZoom = useCallback((factor: number) => {
    const currentScale = nvlRef.current?.getScale()
    if (currentScale !== undefined) {
      nvlRef.current?.setZoom(currentScale * factor)
    }
  }, [])

  const handleClear = useCallback(() => {
    canvasGenerationRef.current += 1
    clear()
    setQueryError(null)
    setTruncationNotice(null)
  }, [clear])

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
          ref={nvlRef}
          nodes={nvlNodes}
          rels={nvlRelationships}
          nvlOptions={nvlOptions}
          mouseEventCallbacks={mouseEventCallbacks}
          onInitializationError={(error: unknown) => {
            setQueryError(error instanceof Error ? error : new Error(String(error)))
          }}
          className="graph-nvl"
        />
      </div>
      <div className="graph-controls" role="group" aria-label="Graph controls">
        <FilledButton onClick={handleFit} isDisabled={!isReady || nodes.size === 0}>
          Fit
        </FilledButton>
        <FilledButton onClick={() => handleZoom(1.2)} isDisabled={!isReady}>
          Zoom in
        </FilledButton>
        <FilledButton onClick={() => handleZoom(1 / 1.2)} isDisabled={!isReady}>
          Zoom out
        </FilledButton>
        <FilledButton onClick={handleClear} isDisabled={!isReady || nodes.size === 0}>
          Clear canvas
        </FilledButton>
      </div>
      <GraphLegend />
      {(queryError !== null || truncationNotice !== null) && (
        <div className="graph-notices">
          {queryError !== null && (
            <Banner variant="danger" isAlert isCloseable onClose={() => setQueryError(null)}>
              Graph query failed: {queryError.message}
            </Banner>
          )}
          {truncationNotice !== null && (
            <Banner variant="info" isCloseable onClose={() => setTruncationNotice(null)}>
              {truncationNotice}
            </Banner>
          )}
        </div>
      )}
    </section>
  )
}

export default GraphCanvas
