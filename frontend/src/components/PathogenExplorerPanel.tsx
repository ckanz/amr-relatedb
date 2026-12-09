import { useMemo, useState } from 'react'
import { Banner, OutlinedButton, Skeleton, TextInput, Typography } from '@neo4j-ndl/react'
import { MagnifyingGlassOutlineIcon } from '@neo4j-ndl/react/icons'
import { getAtlasHubSummaries, type AtlasHubSummary } from '../db/atlasQueries'
import { compareIds, compareNames } from '../db/sorting'
import { MAX_PINNED_PATHOGENS } from '../graph/pathogenAnchors'
import { useAsyncResource } from '../hooks/useAsyncResource'
import type { ActiveQuery } from '../queryPresets'
import type { QueryFilters } from '../types/amr'

type PathogensQuery = Extract<ActiveQuery, { type: 'pathogens' }>

export interface PathogenExplorerPanelProps {
  filters: QueryFilters
  disabled: boolean
  activeQuery: ActiveQuery | null
  onQueryChange: (query: ActiveQuery) => void
}

function comparePathogens(a: AtlasHubSummary, b: AtlasHubSummary): number {
  return (
    Number(b.isPriority) - Number(a.isPriority) ||
    b.geneCount - a.geneCount ||
    compareNames(a.name, b.name) ||
    compareIds(a.id, b.id)
  )
}

/**
 * Pathogen-first entry point: click a bacterium to focus it, or tick "+ Compare" on up to
 * `MAX_PINNED_PATHOGENS` rows to compare them side by side. The selection is derived from the
 * active `pathogens` query, so the canvas and the panel can never disagree.
 */
export function PathogenExplorerPanel({
  filters,
  disabled,
  activeQuery,
  onQueryChange,
}: PathogenExplorerPanelProps) {
  const [filterText, setFilterText] = useState('')
  // `disabled` is true until the database is hydrated, so the load must wait for it.
  const { data, status, error } = useAsyncResource(
    () => getAtlasHubSummaries('Pathogen', filters),
    [filters],
    { disabled },
  )
  const isLoading = status === 'loading' || (status === 'idle' && disabled)
  const pathogens = useMemo(() => [...(data ?? [])].sort(comparePathogens), [data])
  const visiblePathogens = useMemo(() => {
    const normalizedFilter = filterText.trim().toLowerCase()
    return normalizedFilter === ''
      ? pathogens
      : pathogens.filter((pathogen) => pathogen.name.toLowerCase().includes(normalizedFilter))
  }, [pathogens, filterText])

  const selection = useMemo(
    () =>
      activeQuery?.type === 'pathogens'
        ? activeQuery.pathogenIds.map((id, index) => ({
            id,
            name: activeQuery.pathogenNames[index] ?? id,
          }))
        : [],
    [activeQuery],
  )
  const selectedIds = useMemo(() => new Set(selection.map((entry) => entry.id)), [selection])
  const isAtCap = selection.length >= MAX_PINNED_PATHOGENS

  const emit = (next: { id: string; name: string }[]) => {
    const query: PathogensQuery = {
      type: 'pathogens',
      pathogenIds: next.map((entry) => entry.id),
      pathogenNames: next.map((entry) => entry.name),
    }
    onQueryChange(query)
  }

  const toggleCompare = (pathogen: { id: string; name: string }) => {
    if (selectedIds.has(pathogen.id)) {
      if (selection.length > 1) {
        emit(selection.filter((entry) => entry.id !== pathogen.id))
      }
    } else if (!isAtCap) {
      emit([...selection, { id: pathogen.id, name: pathogen.name }])
    }
  }

  return (
    <div className="entity-browser pathogen-explorer-panel">
      {selection.length > 0 && (
        <div className="pathogen-compare-tray" aria-label="Selected pathogens">
          <div className="pathogen-compare-tray-header">
            <Typography variant="body-small" className="entity-browser-muted" aria-live="polite">
              {selection.length === 1
                ? 'Focused on 1 pathogen'
                : `Comparing ${selection.length} of ${MAX_PINNED_PATHOGENS} pathogens`}
            </Typography>
            {selection.length > 1 && (
              <OutlinedButton
                size="small"
                variant="neutral"
                isDisabled={disabled}
                onClick={() => emit(selection.slice(0, 1))}
              >
                Clear to 1
              </OutlinedButton>
            )}
          </div>
          <ul className="pathogen-compare-chips" aria-label="Pathogens in view">
            {selection.map((entry) => (
              <li key={entry.id} className="pathogen-compare-chip">
                <span className="pathogen-compare-chip-name">{entry.name}</span>
                {selection.length > 1 && (
                  <button
                    type="button"
                    className="pathogen-compare-chip-remove"
                    disabled={disabled}
                    aria-label={`Remove ${entry.name} from comparison`}
                    onClick={() => toggleCompare(entry)}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <TextInput
        label="Filter pathogens"
        placeholder="Filter by name…"
        value={filterText}
        onChange={(event) => setFilterText(event.target.value)}
        isDisabled={disabled}
        isClearable
        isFluid
        size="small"
        leadingElement={<MagnifyingGlassOutlineIcon />}
      />
      <Typography variant="body-small" className="entity-browser-count" aria-live="polite">
        {visiblePathogens.length} matching{' '}
        {visiblePathogens.length === 1 ? 'pathogen' : 'pathogens'}
        {isAtCap && ` · ${MAX_PINNED_PATHOGENS}-pathogen comparison limit reached`}
      </Typography>
      {error !== null && !isLoading && (
        <Banner variant="danger" isAlert hasIcon>
          Unable to load pathogens: {error}
        </Banner>
      )}
      <ul className="entity-browser-list" aria-label="Pathogens">
        {isLoading && (
          <li className="entity-browser-loading" role="status">
            <Skeleton width="100%" height="2.5rem" />
            <span>Loading pathogens…</span>
          </li>
        )}
        {!isLoading &&
          error === null &&
          visiblePathogens.map((pathogen) => {
            const isSelected = selectedIds.has(pathogen.id)
            const isFocused = isSelected && selection.length === 1
            const compareDisabled =
              disabled || (!isSelected && isAtCap) || (isSelected && selection.length === 1)
            return (
              <li key={pathogen.id} className="pathogen-row">
                <button
                  type="button"
                  className="entity-browser-item pathogen-row-focus"
                  disabled={disabled}
                  aria-pressed={isFocused}
                  onClick={() => emit([{ id: pathogen.id, name: pathogen.name }])}
                >
                  <span className="entity-browser-item-heading">
                    <span className="entity-browser-item-name">{pathogen.name}</span>
                  </span>
                  <span className="entity-browser-item-metadata">
                    {pathogen.isPriority && (
                      <span
                        className="pathogen-priority-dot"
                        role="img"
                        title="Priority pathogen"
                        aria-label="Priority pathogen"
                      />
                    )}
                    <span className="pathogen-row-meta">
                      {pathogen.geneCount} {pathogen.geneCount === 1 ? 'gene' : 'genes'} ·{' '}
                      {pathogen.plasmidBorneCount} spreadable
                    </span>
                  </span>
                </button>
                <label
                  className="pathogen-compare-toggle"
                  title={
                    !isSelected && isAtCap
                      ? `Up to ${MAX_PINNED_PATHOGENS} pathogens can be compared`
                      : undefined
                  }
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={compareDisabled}
                    aria-label={`Compare ${pathogen.name}`}
                    onChange={() => toggleCompare(pathogen)}
                  />
                  <span>+ Compare</span>
                </label>
              </li>
            )
          })}
      </ul>
      {!isLoading && error === null && visiblePathogens.length === 0 && (
        <div className="entity-browser-empty">
          <Typography variant="body-small">No matching pathogens.</Typography>
          <Typography variant="body-small" className="entity-browser-muted">
            Try another name or broaden the current filters.
          </Typography>
        </div>
      )}
    </div>
  )
}

export default PathogenExplorerPanel
