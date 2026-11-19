import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  Banner,
  ReadOnlyTag,
  Select,
  SelectableTag,
  Switch,
  TextInput,
} from '@neo4j-ndl/react'
import {
  PRESET_QUERIES,
  type ActiveQuery,
} from '../queryPresets'
import { MIN_PREVALENCE_OPTIONS, type QueryFilters } from '../types/amr'

const SEARCH_DEBOUNCE_MS = 350
const PREVALENCE_OPTIONS = MIN_PREVALENCE_OPTIONS.map((value) => ({
  value,
  label: value === 0 ? '0% (all)' : `${value}%`,
}))

type PrevalenceOption = (typeof PREVALENCE_OPTIONS)[number]
export type AppTheme = 'light' | 'dark'

interface TopNavBarProps {
  filters: QueryFilters
  disabled: boolean
  activeQuery: ActiveQuery
  elapsedMs: number | null
  isQuerying: boolean
  queryError: string | null
  noResults: boolean
  theme: AppTheme
  onQueryChange: (query: ActiveQuery) => void
  onFiltersChange: (filters: QueryFilters) => void
  onThemeChange: (theme: AppTheme) => void
  onDismissQueryError: () => void
}

export function TopNavBar({
  filters,
  disabled,
  activeQuery,
  elapsedMs,
  isQuerying,
  queryError,
  noResults,
  theme,
  onQueryChange,
  onFiltersChange,
  onThemeChange,
  onDismissQueryError,
}: TopNavBarProps) {
  const [searchInput, setSearchInput] = useState('')
  const lastRequestedSearchRef = useRef<string | null>(null)

  const runSearch = useCallback(
    (term: string) => {
      lastRequestedSearchRef.current = term
      onQueryChange({ type: 'search', term })
    },
    [onQueryChange],
  )

  useEffect(() => {
    const term = searchInput.trim()
    if (disabled || term.length < 2 || lastRequestedSearchRef.current === term) {
      return
    }

    const timeout = window.setTimeout(() => runSearch(term), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timeout)
  }, [disabled, runSearch, searchInput])

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') {
      return
    }

    event.preventDefault()
    const term = searchInput.trim()
    if (term.length > 0) {
      runSearch(term)
    }
  }

  const selectedPrevalence =
    PREVALENCE_OPTIONS.find((option) => option.value === filters.minPrevalence) ??
    PREVALENCE_OPTIONS[0]

  return (
    <div className="top-nav-content">
      <div className="top-nav-bar">
        <div className="top-nav-heading">
          <p className="top-nav-eyebrow">AMR Graph Explorer</p>
          <h2>{filters.priorityOnly ? 'Priority Pathogen Explorer' : 'Full Pathogen Explorer'}</h2>
          <span className={`top-nav-state ${disabled ? 'is-loading' : 'is-ready'}`}>
            {disabled ? 'Hydrating database…' : 'Database ready'}
          </span>
        </div>
        <div className="top-nav-search">
          <TextInput
            label="Search pathogens, genes, or drug classes"
            placeholder="Search the CARD graph…"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            htmlAttributes={{ onKeyDown: handleSearchKeyDown }}
            isDisabled={disabled}
            isLoading={isQuerying}
            isClearable
            isFluid
            size="small"
          />
        </div>
        <div className="top-nav-filter-controls" aria-label="Query filters">
          <Switch
            label="Priority pathogens only"
            isChecked={filters.priorityOnly}
            isDisabled={disabled}
            onChange={(event) =>
              onFiltersChange({ ...filters, priorityOnly: event.target.checked })
            }
          />
          <Select<PrevalenceOption>
            type="select"
            label="Min prevalence"
            size="small"
            isDisabled={disabled}
            selectProps={{
              options: PREVALENCE_OPTIONS,
              value: selectedPrevalence,
              isSearchable: false,
              onChange: (option) => {
                if (option !== null) {
                  onFiltersChange({ ...filters, minPrevalence: option.value })
                }
              },
            }}
          />
          <Switch
            label="Include strict variants"
            isChecked={filters.includeStrictVariants}
            isDisabled={disabled}
            onChange={(event) =>
              onFiltersChange({ ...filters, includeStrictVariants: event.target.checked })
            }
          />
        </div>
        <div className="top-nav-preferences">
          <Switch
            label="Dark theme"
            isChecked={theme === 'dark'}
            onChange={(event) => onThemeChange(event.target.checked ? 'dark' : 'light')}
          />
          <ReadOnlyTag size="small">
            {isQuerying
              ? 'Running query…'
              : `Last query: ${elapsedMs === null ? '—' : elapsedMs.toFixed(1)} ms`}
          </ReadOnlyTag>
        </div>
      </div>
      <div className="top-nav-presets" role="group" aria-label="Preset graph views">
        {PRESET_QUERIES.map((preset) => (
          <SelectableTag
            key={preset.id}
            size="small"
            isDisabled={disabled}
            isSelected={activeQuery.type === 'preset' && activeQuery.presetId === preset.id}
            onClick={() => onQueryChange({ type: 'preset', presetId: preset.id })}
          >
            {preset.label}
          </SelectableTag>
        ))}
      </div>
      {(queryError !== null || noResults) && (
        <div className="top-nav-notices">
          {queryError !== null && (
            <Banner variant="danger" isAlert isCloseable onClose={onDismissQueryError}>
              Query failed: {queryError}
            </Banner>
          )}
          {noResults && <Banner variant="info">No results with current filters</Banner>}
        </div>
      )}
    </div>
  )
}

export default TopNavBar
