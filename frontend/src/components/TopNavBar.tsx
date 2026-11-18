import type { QueryFilters } from '../types/amr'

interface TopNavBarProps {
  filters: QueryFilters
  disabled: boolean
}

function describeFilters(filters: QueryFilters): string {
  const pathogens = filters.priorityOnly ? 'priority pathogens' : 'all pathogens'
  const prevalence = filters.includeStrictVariants
    ? `strict-variant hits ≥ ${filters.minPrevalence}%`
    : `perfect hits ≥ ${filters.minPrevalence}%`

  return `${pathogens}, ${prevalence}`
}

export function TopNavBar({ filters, disabled }: TopNavBarProps) {
  return (
    <div className="top-nav-bar">
      <div>
        <p className="top-nav-eyebrow">AMR Graph Explorer</p>
        <h2>{filters.priorityOnly ? 'ESKAPE Explorer' : 'Full Pathogen Explorer'}</h2>
      </div>
      <div className="top-nav-status">
        <span className="top-nav-filters">{describeFilters(filters)}</span>
        <span className={`top-nav-state ${disabled ? 'is-loading' : 'is-ready'}`}>
          {disabled ? 'Hydrating database…' : 'Database ready'}
        </span>
      </div>
    </div>
  )
}

export default TopNavBar
