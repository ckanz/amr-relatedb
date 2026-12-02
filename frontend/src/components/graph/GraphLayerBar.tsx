import type { GraphDisplayOptions, LayoutMode } from '../../types/amr'
import { MAX_PINNED_PATHOGENS } from '../../graph/pathogenAnchors'

/** Number of loaded elements per toggleable layer, shown as live pill counts. */
export interface GraphLayerCounts {
  drugClasses: number
  mechanisms: number
}

interface GraphLayerBarProps {
  displayOptions: GraphDisplayOptions
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
  effectiveLayout: LayoutMode
  pathogenCount: number
  counts: GraphLayerCounts
}

interface LayerPill {
  key: keyof GraphDisplayOptions
  label: string
  count?: number
  disabled?: boolean
  hint: string
  className?: string
}

/**
 * Plain-English layer pills (`aria-pressed` buttons) for the graph workspace. Toggling a pill
 * only updates `displayOptions`; the visible graph is re-projected client-side from the loaded
 * graph, so no query runs and no expansion state is lost.
 */
export function GraphLayerBar({
  displayOptions,
  onDisplayOptionsChange,
  effectiveLayout,
  pathogenCount,
  counts,
}: GraphLayerBarProps) {
  const canPin =
    effectiveLayout === 'forceDirected' &&
    pathogenCount >= 1 &&
    pathogenCount <= MAX_PINNED_PATHOGENS
  const pills: LayerPill[] = [
    {
      key: 'showDrugClasses',
      label: 'Antibiotics',
      count: counts.drugClasses,
      hint: 'Show the antibiotic classes each gene resists',
    },
    {
      key: 'showMechanisms',
      label: 'How it resists',
      count: counts.mechanisms,
      hint: 'Show the mechanisms genes use to resist antibiotics',
    },
    {
      key: 'plasmidOnly',
      label: 'Spreadable only',
      hint: 'Only show genes that spread between bacteria on plasmids',
      className: 'graph-layer-pill-plasmid',
    },
    {
      key: 'groupByGeneFamily',
      label: 'Gene families',
      disabled: effectiveLayout === 'circular',
      hint:
        effectiveLayout === 'circular'
          ? 'Gene family grouping is not available in the circular layout'
          : 'Group related resistance genes together',
    },
    {
      key: 'pinPathogens',
      label: 'Pin bacteria',
      disabled: !canPin,
      hint: canPin
        ? 'Anchor bacteria at fixed positions'
        : `Pinning needs the force-directed layout and 1 to ${MAX_PINNED_PATHOGENS} bacteria`,
    },
  ]

  return (
    <div className="graph-layer-bar" role="group" aria-label="Graph layers">
      {pills.map(({ key, label, count, disabled = false, hint, className }) => {
        const pressed = displayOptions[key]
        return (
          <button
            key={key}
            type="button"
            className={[
              'graph-layer-pill',
              className,
              pressed ? 'graph-layer-pill-active' : undefined,
            ]
              .filter(Boolean)
              .join(' ')}
            aria-pressed={pressed}
            disabled={disabled}
            title={hint}
            onClick={() => onDisplayOptionsChange({ ...displayOptions, [key]: !pressed })}
          >
            {label}
            {count !== undefined && count > 0 && (
              <span className="graph-layer-pill-count">{count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
