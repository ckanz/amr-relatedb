import { useRef } from 'react'
import { Typography } from '@neo4j-ndl/react'
import { FunnelIconOutline } from '@neo4j-ndl/react/icons'
import {
  DEFAULT_RELATIONSHIP_COLOR,
  HARBORS_COLOR,
  NON_PRIORITY_PATHOGEN_COLOR,
  PLASMID_HARBORS_COLOR,
} from '../../graph/nvlStyling'
import {
  DEFAULT_GRAPH_DISPLAY_OPTIONS,
  LABEL_COLORS,
  type GraphDisplayOptions,
  type NodeLabel,
  type QueryFilters,
} from '../../types/amr'

/** Number of loaded nodes per label, shown as live counts on the label toggles. */
export interface GraphKeyCounts {
  resistanceGenes: number
  drugClasses: number
  mechanisms: number
}

interface GraphKeyProps {
  displayOptions: GraphDisplayOptions
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
  filters: QueryFilters
  counts: GraphKeyCounts
  /** Current focus summary, e.g. "Focused on 1 pathogen"; omitted when nothing is focused. */
  focusSummary?: string | null
}

type DisplayFlag = keyof GraphDisplayOptions

/** Node labels with a legend toggle; pathogens are always shown as the map's anchors. */
type ToggleableLabel = Exclude<NodeLabel, 'Pathogen'>

interface KeyRelationship {
  swatch: 'harbors' | 'relationship'
  color: string
  /** Relationship type as shown in the graph, e.g. `CONFERS_RESISTANCE_TO`. */
  name: string
  /** Plain words for the accessible name, e.g. "confers resistance to". */
  spokenName: string
}

interface KeyEntry {
  /** Stable React key and primary flag. */
  key: DisplayFlag
  /** Every flag this toggle switches together (a node label and its incoming relationship). */
  flags: ReadonlyArray<DisplayFlag>
  name: string
  hint: string
  swatch: 'node' | 'harbors' | 'plasmid' | 'relationship'
  color: string
  /** Relationship swatch shown beside a combined node toggle. */
  relationship?: KeyRelationship
  /** Live loaded-node count shown on node toggles. */
  count?: number
  /** Disabled while the resistance-gene/HARBORS layer is off. */
  disabled?: boolean
}

/** Plain-English display names for the node labels, matching the graph's captions. */
const NODE_DISPLAY_NAMES: Record<NodeLabel, string> = {
  Pathogen: 'Pathogen',
  ResistanceGene: 'Resistance gene',
  DrugClass: 'Drug class',
  Mechanism: 'Mechanism',
}

/**
 * Node layers, each combined with the relationship that leads to it: a gene, drug class,
 * or mechanism without its incoming links would only float unconnected, so the two are
 * always shown or hidden together.
 */
const NODE_ENTRIES: Array<{
  label: ToggleableLabel
  flags: ReadonlyArray<DisplayFlag>
  hint: string
  relationship?: KeyEntry['relationship']
  dependsOnGenes?: boolean
}> = [
  {
    label: 'ResistanceGene',
    flags: ['showResistanceGenes', 'showHarbors'],
    hint: 'Show or hide resistance genes and the HARBORS links from the bacteria that carry them',
    relationship: {
      swatch: 'harbors',
      color: HARBORS_COLOR,
      name: 'HARBORS',
      spokenName: 'harbors',
    },
  },
  {
    label: 'DrugClass',
    flags: ['showDrugClasses', 'showConfersResistance'],
    hint: 'Show or hide antibiotic classes and the CONFERS_RESISTANCE_TO links from genes',
    relationship: {
      swatch: 'relationship',
      color: DEFAULT_RELATIONSHIP_COLOR,
      name: 'CONFERS_RESISTANCE_TO',
      spokenName: 'confers resistance to',
    },
    dependsOnGenes: true,
  },
  {
    label: 'Mechanism',
    flags: ['showMechanisms', 'showUsesMechanism'],
    hint: 'Show or hide resistance mechanisms and the USES_MECHANISM links from genes',
    relationship: {
      swatch: 'relationship',
      color: DEFAULT_RELATIONSHIP_COLOR,
      name: 'USES_MECHANISM',
      spokenName: 'uses mechanism',
    },
    dependsOnGenes: true,
  },
]

/** Flags of the layers that only connect through genes (drug classes and mechanisms). */
const GENE_DEPENDENT_FLAGS: ReadonlyArray<DisplayFlag> = NODE_ENTRIES.filter(
  (entry) => entry.dependsOnGenes === true,
).flatMap((entry) => entry.flags)

type DependentFlagValues = Partial<Record<DisplayFlag, boolean>>

function dependentFlagValues(options: GraphDisplayOptions): DependentFlagValues {
  return Object.fromEntries(GENE_DEPENDENT_FLAGS.map((flag) => [flag, options[flag]]))
}

/** Mutually exclusive HARBORS filters; turning either on always shows less of the graph. */
type HarborsFilter = 'spreadable' | 'chromosomal'

/**
 * Combined graph key and layer switches, rendered once at the top of the canvas. Each
 * node label is an `aria-pressed` toggle that hides or shows that group together with
 * the relationship leading to it (genes with HARBORS, drug classes with
 * CONFERS_RESISTANCE_TO, mechanisms with USES_MECHANISM), so the key can never drift
 * from what is rendered. Toggling only updates `displayOptions`; the graph is
 * re-projected client-side from the loaded graph, so no query runs and no expansion
 * state is lost. Drug classes and mechanisms connect only through genes, so their
 * toggles switch off and are disabled while genes are off. Pathogen pinning is always
 * active in the force-directed layout, so it has no entry here. Below a divider, "Spreadable only" and "Chromosomal only" are
 * mutually exclusive filters on `HARBORS` links: turning either on shows less.
 */
export function GraphKey({
  displayOptions,
  onDisplayOptionsChange,
  filters,
  counts,
  focusSummary = null,
}: GraphKeyProps) {
  const nodeCounts: Record<ToggleableLabel, number> = {
    ResistanceGene: counts.resistanceGenes,
    DrugClass: counts.drugClasses,
    Mechanism: counts.mechanisms,
  }
  // A combined toggle is on only when every flag it controls is on; clicking sets them
  // all to the opposite, which also repairs options whose flags disagree.
  const isPressed = (flags: ReadonlyArray<DisplayFlag>) =>
    flags.every((flag) => displayOptions[flag])
  const genesEnabled = displayOptions.showResistanceGenes && displayOptions.showHarbors
  const nodeEntries: KeyEntry[] = NODE_ENTRIES.map(
    ({ label, flags, hint, relationship, dependsOnGenes }) => ({
      key: flags[0],
      flags,
      name: NODE_DISPLAY_NAMES[label],
      hint,
      swatch: 'node',
      color: LABEL_COLORS[label],
      relationship,
      count: nodeCounts[label],
      disabled: dependsOnGenes === true && !genesEnabled,
    }),
  )

  // Drug classes and mechanisms only connect through genes, so switching genes off
  // switches them off too; switching genes back on restores what they were before.
  const savedDependentsRef = useRef<DependentFlagValues | null>(null)
  const toggle = (flags: ReadonlyArray<DisplayFlag>) => {
    const next = !isPressed(flags)
    const updated = { ...displayOptions }
    for (const flag of flags) {
      updated[flag] = next
    }
    if (flags.includes('showResistanceGenes')) {
      if (next) {
        Object.assign(
          updated,
          savedDependentsRef.current ?? dependentFlagValues(DEFAULT_GRAPH_DISPLAY_OPTIONS),
        )
        savedDependentsRef.current = null
      } else {
        savedDependentsRef.current = dependentFlagValues(displayOptions)
        for (const flag of GENE_DEPENDENT_FLAGS) {
          updated[flag] = false
        }
      }
    }
    onDisplayOptionsChange(updated)
  }

  // "Spreadable only" keeps plasmid-borne HARBORS links (`plasmidOnly`); "Chromosomal
  // only" hides them (`showPlasmidBorne: false`). Both reduce the graph when on, and
  // turning one on turns the other off, so they can never hide every HARBORS link.
  const harborsFilter: HarborsFilter | null = displayOptions.plasmidOnly
    ? 'spreadable'
    : !displayOptions.showPlasmidBorne
      ? 'chromosomal'
      : null
  const toggleHarborsFilter = (filter: HarborsFilter) => {
    const next = harborsFilter === filter ? null : filter
    onDisplayOptionsChange({
      ...displayOptions,
      plasmidOnly: next === 'spreadable',
      showPlasmidBorne: next !== 'chromosomal',
    })
  }

  const renderToggle = ({
    key,
    flags,
    name,
    hint,
    swatch,
    color,
    relationship,
    count,
    disabled,
  }: KeyEntry) => {
    const pressed = isPressed(flags)
    const hasCount = count !== undefined && count > 0
    // Spoken without the underscored relationship type, which screen readers spell out.
    const label = [
      name,
      ...(hasCount ? [`${count} loaded`] : []),
      ...(relationship === undefined ? [] : [`with ${relationship.spokenName} links`]),
    ].join(', ')
    return (
      <button
        key={key}
        type="button"
        className={`graph-key-toggle${pressed ? ' graph-key-toggle-active' : ''}`}
        aria-pressed={pressed}
        aria-label={label}
        disabled={disabled}
        title={hint}
        onClick={() => toggle(flags)}
      >
        {relationship !== undefined && (
          <span className="graph-key-relationship">
            <span
              className={`graph-key-swatch graph-key-swatch-${relationship.swatch}`}
              style={{ backgroundColor: relationship.color }}
              aria-hidden="true"
            />
            <span className="graph-key-relationship-name">{relationship.name}</span>
          </span>
        )}
        <span
          className={`graph-key-swatch graph-key-swatch-${swatch}`}
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
        {name}
        {hasCount && <span className="graph-key-count">{count}</span>}
      </button>
    )
  }

  return (
    <aside className="graph-key" aria-label="Graph key">
      <Typography as="h3" variant="subheading-small">
        Graph key
      </Typography>
      {focusSummary !== null && (
        <p className="graph-key-focus" aria-live="polite">
          {focusSummary}
        </p>
      )}
      <div className="graph-key-toggles" role="group" aria-label="Graph layers">
        {nodeEntries.map(renderToggle)}
        <div
          className="graph-key-divider"
          role="separator"
          aria-orientation="horizontal"
        />
        <button
          type="button"
          className={`graph-key-toggle graph-key-plasmid${
            harborsFilter === 'spreadable' ? ' graph-key-toggle-active' : ''
          }`}
          aria-pressed={harborsFilter === 'spreadable'}
          title="Only show plasmid-borne HARBORS links: genes that spread between bacteria"
          onClick={() => toggleHarborsFilter('spreadable')}
        >
          <FunnelIconOutline className="graph-key-filter-icon" aria-hidden="true" />
          <span
            className="graph-key-swatch graph-key-swatch-plasmid"
            style={{ backgroundColor: PLASMID_HARBORS_COLOR }}
            aria-hidden="true"
          />
          Spreadable only
        </button>
        <button
          type="button"
          className={`graph-key-toggle${
            harborsFilter === 'chromosomal' ? ' graph-key-toggle-active' : ''
          }`}
          aria-pressed={harborsFilter === 'chromosomal'}
          title="Only show HARBORS links without plasmid measurements: genes that stay on the chromosome"
          onClick={() => toggleHarborsFilter('chromosomal')}
        >
          <FunnelIconOutline className="graph-key-filter-icon" aria-hidden="true" />
          <span
            className="graph-key-swatch graph-key-swatch-harbors"
            style={{ backgroundColor: HARBORS_COLOR }}
            aria-hidden="true"
          />
          Chromosomal only
        </button>
      </div>
      <div className="graph-key-pathogen-colors">
        <span className="graph-key-pathogen-color">
          <span
            className="graph-key-swatch graph-key-swatch-node"
            style={{ backgroundColor: LABEL_COLORS.Pathogen }}
            aria-hidden="true"
          />
          Priority pathogen
        </span>
        {!filters.priorityOnly && (
          <span className="graph-key-pathogen-color">
            <span
              className="graph-key-swatch graph-key-swatch-node"
              style={{ backgroundColor: NON_PRIORITY_PATHOGEN_COLOR }}
              aria-hidden="true"
            />
            Non-priority pathogen
          </span>
        )}
      </div>
    </aside>
  )
}
