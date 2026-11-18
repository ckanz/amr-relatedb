import type { QueryFilters } from '../types/amr'

interface GraphCanvasProps {
  filters: QueryFilters
}

export function GraphCanvas({ filters }: GraphCanvasProps) {
  return (
    <section
      className="graph-canvas"
      aria-label="AMR graph canvas"
      data-priority-only={filters.priorityOnly}
      data-min-prevalence={filters.minPrevalence}
      data-include-strict-variants={filters.includeStrictVariants}
    >
      <p>Graph visualization will appear here once hydration completes.</p>
    </section>
  )
}

export default GraphCanvas
