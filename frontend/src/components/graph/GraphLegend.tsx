import { GraphLabel, Typography } from '@neo4j-ndl/react'
import {
  HARBORS_COLOR,
  NON_PRIORITY_PATHOGEN_COLOR,
  PLASMID_HARBORS_COLOR,
} from '../../graph/nvlStyling'
import { LABEL_COLORS, type NodeLabel, type QueryFilters } from '../../types/amr'

const NODE_LABELS: Array<{ label: NodeLabel; name: string }> = [
  { label: 'Pathogen', name: 'Pathogen' },
  { label: 'ResistanceGene', name: 'Resistance gene' },
  { label: 'DrugClass', name: 'Drug class' },
  { label: 'Mechanism', name: 'Mechanism' },
]

export function GraphLegend({ filters }: { filters: QueryFilters }) {
  return (
    <aside className="graph-legend" aria-label="Graph legend">
      <Typography as="h3" variant="subheading-small">
        Graph key
      </Typography>
      <div className="legend-node-types">
        {NODE_LABELS.map(({ label, name }) => (
          <GraphLabel key={label} as="span" type="node" size="small" color={LABEL_COLORS[label]}>
            {name}
          </GraphLabel>
        ))}
      </div>
      <div className="legend-relationships">
        {!filters.priorityOnly && (
          <span className="legend-relationship-item">
            <span
              className="legend-node-swatch legend-node-swatch-small"
              style={{ backgroundColor: NON_PRIORITY_PATHOGEN_COLOR }}
            />
            Non-priority pathogen
          </span>
        )}
        <span className="legend-relationship-item">
          <span className="legend-relationship-swatch" style={{ backgroundColor: HARBORS_COLOR }} />
          HARBORS
        </span>
        <span className="legend-relationship-item">
          <span
            className="legend-relationship-swatch legend-relationship-swatch-plasmid"
            style={{ backgroundColor: PLASMID_HARBORS_COLOR }}
          />
          Plasmid-borne
        </span>
      </div>
    </aside>
  )
}
