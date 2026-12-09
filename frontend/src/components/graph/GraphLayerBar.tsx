import type { GraphDisplayOptions } from '../../types/amr'

/** Number of loaded elements per toggleable layer, shown as live pill counts. */
export interface GraphLayerCounts {
  drugClasses: number
  mechanisms: number
}

interface GraphLayerBarProps {
  displayOptions: GraphDisplayOptions
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
  counts: GraphLayerCounts
}

interface LayerPill {
  key: keyof GraphDisplayOptions
  label: string
  count?: number
  hint: string
  className?: string
}

/**
 * Plain-English layer pills (`aria-pressed` buttons) for the graph workspace. Toggling a pill
 * only updates `displayOptions`; the visible graph is re-projected client-side from the loaded
 * graph, so no query runs and no expansion state is lost. Pathogen pinning is always active in
 * the force-directed layout (1 to 6 bacteria), so it has no pill here.
 */
export function GraphLayerBar({
  displayOptions,
  onDisplayOptionsChange,
  counts,
}: GraphLayerBarProps) {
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
  ]

  return (
    <div className="graph-layer-bar" role="group" aria-label="Graph layers">
      {pills.map(({ key, label, count, hint, className }) => {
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
