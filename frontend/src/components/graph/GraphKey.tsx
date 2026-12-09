import { Typography } from '@neo4j-ndl/react'
import {
  DEFAULT_RELATIONSHIP_COLOR,
  HARBORS_COLOR,
  NON_PRIORITY_PATHOGEN_COLOR,
  PLASMID_HARBORS_COLOR,
} from '../../graph/nvlStyling'
import {
  LABEL_COLORS,
  type GraphDisplayOptions,
  type NodeLabel,
  type QueryFilters,
} from '../../types/amr'

/** Number of loaded nodes per label, shown as live counts on the label toggles. */
export interface GraphKeyCounts {
  pathogens: number
  resistanceGenes: number
  drugClasses: number
  mechanisms: number
}

interface GraphKeyProps {
  displayOptions: GraphDisplayOptions
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
  filters: QueryFilters
  counts: GraphKeyCounts
}

interface KeyEntry {
  key: keyof GraphDisplayOptions
  name: string
  hint: string
  swatch: 'node' | 'harbors' | 'plasmid' | 'relationship'
  color: string
}

/** Plain-English display names for the node labels, matching the graph's captions. */
const NODE_DISPLAY_NAMES: Record<NodeLabel, string> = {
  Pathogen: 'Pathogen',
  ResistanceGene: 'Resistance gene',
  DrugClass: 'Drug class',
  Mechanism: 'Mechanism',
}

/** Live loaded-node counts per label, matched to toggles by display name. */
const NODE_LABEL_KEYS: Record<NodeLabel, keyof GraphDisplayOptions> = {
  Pathogen: 'showPathogens',
  ResistanceGene: 'showResistanceGenes',
  DrugClass: 'showDrugClasses',
  Mechanism: 'showMechanisms',
}

const NODE_ENTRIES: Array<{ label: NodeLabel; hint: string }> = [
  { label: 'Pathogen', hint: 'Show or hide bacteria in the graph' },
  { label: 'ResistanceGene', hint: 'Show or hide resistance genes in the graph' },
  { label: 'DrugClass', hint: 'Show or hide the antibiotic classes each gene resists' },
  { label: 'Mechanism', hint: 'Show or hide the mechanisms genes use to resist antibiotics' },
]

const RELATIONSHIP_ENTRIES: KeyEntry[] = [
  {
    key: 'showHarbors',
    name: 'HARBORS',
    hint: 'Show or hide the links between bacteria and the resistance genes they carry',
    swatch: 'harbors',
    color: HARBORS_COLOR,
  },
  {
    key: 'showPlasmidBorne',
    name: 'Plasmid-borne',
    hint: 'Show or hide HARBORS links measured on plasmids, which spread between bacteria',
    swatch: 'plasmid',
    color: PLASMID_HARBORS_COLOR,
  },
  {
    key: 'showConfersResistance',
    name: 'CONFERS_RESISTANCE_TO',
    hint: 'Show or hide the links from genes to the antibiotics they resist',
    swatch: 'relationship',
    color: DEFAULT_RELATIONSHIP_COLOR,
  },
  {
    key: 'showUsesMechanism',
    name: 'USES_MECHANISM',
    hint: 'Show or hide the links from genes to the mechanisms they use to resist',
    swatch: 'relationship',
    color: DEFAULT_RELATIONSHIP_COLOR,
  },
]

/**
 * Combined graph key and layer switches, rendered once at the top of the canvas. Every
 * node label and relationship type is an `aria-pressed` toggle that hides or shows that
 * group in the projected graph, so the key can never drift from what is rendered.
 * Toggling only updates `displayOptions`; the graph is re-projected client-side from the
 * loaded graph, so no query runs and no expansion state is lost. Pathogen pinning is
 * always active in the force-directed layout, so it has no entry here; "Spreadable only"
 * keeps its plain-English pill because it filters `HARBORS` rather than one group.
 */
export function GraphKey({
  displayOptions,
  onDisplayOptionsChange,
  filters,
  counts,
}: GraphKeyProps) {
  const nodeEntries: KeyEntry[] = NODE_ENTRIES.map(({ label, hint }) => ({
    key: NODE_LABEL_KEYS[label],
    name: NODE_DISPLAY_NAMES[label],
    hint,
    swatch: 'node',
    color: LABEL_COLORS[label],
  }))
  const nodeCounts: Record<string, number | undefined> = {
    Pathogen: counts.pathogens,
    'Resistance gene': counts.resistanceGenes,
    'Drug class': counts.drugClasses,
    Mechanism: counts.mechanisms,
  }

  const toggle = (key: KeyEntry['key']) => {
    onDisplayOptionsChange({ ...displayOptions, [key]: !displayOptions[key] })
  }

  const renderToggle = ({ key, name, hint, swatch, color }: KeyEntry) => {
    const pressed = displayOptions[key]
    const count = nodeCounts[name]
    return (
      <button
        key={key}
        type="button"
        className={`graph-key-toggle${pressed ? ' graph-key-toggle-active' : ''}`}
        aria-pressed={pressed}
        title={hint}
        onClick={() => toggle(key)}
      >
        <span
          className={`graph-key-swatch graph-key-swatch-${swatch}`}
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
        {name}
        {count !== undefined && count > 0 && <span className="graph-key-count">{count}</span>}
      </button>
    )
  }

  return (
    <aside className="graph-key" aria-label="Graph key">
      <Typography as="h3" variant="subheading-small">
        Graph key
      </Typography>
      <div className="graph-key-toggles" role="group" aria-label="Graph layers">
        {nodeEntries.map(renderToggle)}
        {RELATIONSHIP_ENTRIES.map(renderToggle)}
        <button
          type="button"
          className={`graph-key-toggle graph-key-plasmid${
            displayOptions.plasmidOnly ? ' graph-key-toggle-active' : ''
          }`}
          aria-pressed={displayOptions.plasmidOnly}
          title="Only show genes that spread between bacteria on plasmids"
          onClick={() => toggle('plasmidOnly')}
        >
          Spreadable only
        </button>
      </div>
      {!filters.priorityOnly && (
        <div className="graph-key-nonpriority">
          <span
            className="graph-key-swatch graph-key-swatch-node"
            style={{ backgroundColor: NON_PRIORITY_PATHOGEN_COLOR }}
            aria-hidden="true"
          />
          Non-priority pathogen
        </div>
      )}
    </aside>
  )
}
