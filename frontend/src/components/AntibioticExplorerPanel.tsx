import { useMemo, useState } from 'react'
import { Banner, Skeleton, TextInput, Typography } from '@neo4j-ndl/react'
import { MagnifyingGlassOutlineIcon } from '@neo4j-ndl/react/icons'
import {
  getDrugClassDirectory,
  type DrugClassDirectoryEntry,
} from '../db/drugClassQueries'
import { compareIds, compareNames } from '../db/sorting'
import { useAsyncResource } from '../hooks/useAsyncResource'
import {
  compareModifierLabel,
  hasCompareModifier,
  useModifierKey,
} from '../hooks/useModifierKey'
import type { ActiveQuery } from '../queryPresets'
import type { GraphNode, QueryFilters } from '../types/amr'

type DrugClassesQuery = Extract<ActiveQuery, { type: 'drugClasses' }>

interface SelectionEntry {
  id: string
  name: string
}

/** Props for the antibiotic focus and comparison directory. */
export interface AntibioticExplorerPanelProps {
  /** Shared prevalence and pathogen filters applied to directory counts and queries. */
  filters: QueryFilters
  /** Disables loading and controls until the local database is ready. */
  disabled: boolean
  /** Prevents successive compare toggles from overwriting a pending query. */
  isQuerying: boolean
  /** Query whose ordering and type are reflected in the selection. */
  activeQuery: ActiveQuery | null
  /** Loaded scene nodes used to keep comparison ticks synchronized with the canvas. */
  graphNodes: ReadonlyMap<string, GraphNode>
  /** Emits a single-antibiotic focus or a multi-antibiotic comparison. */
  onQueryChange: (query: ActiveQuery) => void
}

function compareAntibiotics(a: DrugClassDirectoryEntry, b: DrugClassDirectoryEntry): number {
  return (
    b.geneCount - a.geneCount ||
    b.pathogenCount - a.pathogenCount ||
    compareNames(a.name, b.name) ||
    compareIds(a.id, b.id)
  )
}

function sceneName(node: GraphNode): string {
  return typeof node.properties.name === 'string' && node.properties.name !== ''
    ? node.properties.name
    : node.id
}

/**
 * Antibiotic-first entry point with click-to-focus and uncapped `+ Compare` selection.
 * Selection is derived from the visible scene, so searches, quick views, and Clear stay in sync.
 */
export function AntibioticExplorerPanel({
  filters,
  disabled,
  isQuerying,
  activeQuery,
  graphNodes,
  onQueryChange,
}: AntibioticExplorerPanelProps) {
  const [filterText, setFilterText] = useState('')
  const [showSelectedOnly, setShowSelectedOnly] = useState(false)
  const modifierPressed = useModifierKey()
  const modifierLabel = compareModifierLabel()
  const { data, status, error } = useAsyncResource(
    () => getDrugClassDirectory(filters),
    [filters],
    { disabled },
  )
  const isLoading = status === 'loading' || (status === 'idle' && disabled)
  const antibiotics = useMemo(() => [...(data ?? [])].sort(compareAntibiotics), [data])

  const selection = useMemo<SelectionEntry[]>(() => {
    const sceneEntries = Array.from(graphNodes.values())
      .filter((node) => node.label === 'DrugClass')
      .map((node) => ({ id: node.id, name: sceneName(node) }))
    if (activeQuery?.type !== 'drugClasses') {
      return sceneEntries
    }

    const sceneById = new Map(sceneEntries.map((entry) => [entry.id, entry]))
    const ordered = activeQuery.drugClassIds
      .map((id) => sceneById.get(id))
      .filter((entry): entry is SelectionEntry => entry !== undefined)
    const orderedIds = new Set(ordered.map((entry) => entry.id))
    return [...ordered, ...sceneEntries.filter((entry) => !orderedIds.has(entry.id))]
  }, [activeQuery, graphNodes])
  const selectedIds = useMemo(() => new Set(selection.map((entry) => entry.id)), [selection])
  const visibleAntibiotics = useMemo(() => {
    const normalizedFilter = filterText.trim().toLowerCase()
    return antibiotics.filter(
      (antibiotic) =>
        (!showSelectedOnly || selectedIds.has(antibiotic.id)) &&
        (normalizedFilter === '' || antibiotic.name.toLowerCase().includes(normalizedFilter)),
    )
  }, [antibiotics, filterText, selectedIds, showSelectedOnly])

  const emit = (next: SelectionEntry[]) => {
    const query: DrugClassesQuery = {
      type: 'drugClasses',
      drugClassIds: next.map((entry) => entry.id),
      drugClassNames: next.map((entry) => entry.name),
    }
    onQueryChange(query)
  }

  const toggleCompare = (antibiotic: SelectionEntry) => {
    if (selectedIds.has(antibiotic.id)) {
      if (selection.length > 1) {
        emit(selection.filter((entry) => entry.id !== antibiotic.id))
      }
    } else {
      emit([...selection, { id: antibiotic.id, name: antibiotic.name }])
    }
  }

  return (
    <div className="entity-browser antibiotic-explorer-panel">
      <TextInput
        label="Filter antibiotics"
        placeholder="Filter by drug class…"
        value={filterText}
        onChange={(event) => setFilterText(event.target.value)}
        isDisabled={disabled}
        isClearable
        isFluid
        size="small"
        leadingElement={<MagnifyingGlassOutlineIcon />}
      />
      <label className="pathogen-selected-filter">
        <input
          type="checkbox"
          checked={showSelectedOnly}
          disabled={disabled}
          aria-label="Show selected antibiotics only"
          onChange={(event) => setShowSelectedOnly(event.target.checked)}
        />
        <span>Selected only</span>
      </label>
      <Typography variant="body-small" className="entity-browser-hint">
        Click a card to focus only it. Use + Compare or {modifierLabel}-click to add or remove.
      </Typography>
      <Typography variant="body-small" className="entity-browser-count" aria-live="polite">
        {visibleAntibiotics.length} matching{' '}
        {visibleAntibiotics.length === 1 ? 'antibiotic' : 'antibiotics'}
      </Typography>
      {error !== null && !isLoading && (
        <Banner variant="danger" isAlert hasIcon>
          Unable to load antibiotics: {error}
        </Banner>
      )}
      <ul className="entity-browser-list" aria-label="Antibiotics">
        {isLoading && (
          <li className="entity-browser-loading" role="status">
            <Skeleton width="100%" height="2.5rem" />
            <span>Loading antibiotics…</span>
          </li>
        )}
        {!isLoading &&
          error === null &&
          visibleAntibiotics.map((antibiotic) => {
            const isSelected = selectedIds.has(antibiotic.id)
            const compareDisabled =
              disabled || isQuerying || (isSelected && selection.length === 1)
            return (
              <li key={antibiotic.id} className="pathogen-row">
                <button
                  type="button"
                  className="entity-browser-item pathogen-row-focus"
                  disabled={disabled}
                  aria-current={isSelected ? 'true' : undefined}
                  data-modifier={modifierPressed && !isQuerying ? 'true' : undefined}
                  title={
                    modifierPressed
                      ? 'Add or remove from comparison'
                      : `Focus only this antibiotic (${modifierLabel}-click to compare)`
                  }
                  onClick={(event) => {
                    if (hasCompareModifier(event)) {
                      // Like the + Compare checkbox, comparison waits for the running query.
                      if (!isQuerying) {
                        toggleCompare({ id: antibiotic.id, name: antibiotic.name })
                      }
                    } else {
                      emit([{ id: antibiotic.id, name: antibiotic.name }])
                    }
                  }}
                >
                  <span className="entity-browser-item-heading">
                    <span className="entity-browser-item-name">{antibiotic.name}</span>
                  </span>
                  <span className="entity-browser-item-metadata">
                    <span className="pathogen-row-meta">
                      {antibiotic.geneCount} {antibiotic.geneCount === 1 ? 'gene' : 'genes'} ·{' '}
                      {antibiotic.pathogenCount}{' '}
                      {antibiotic.pathogenCount === 1 ? 'pathogen' : 'pathogens'}
                    </span>
                  </span>
                </button>
                <label
                  className={`pathogen-compare-toggle${
                    compareDisabled ? ' pathogen-compare-toggle-disabled' : ''
                  }`}
                  title="Add or remove from comparison without changing the other cards"
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={compareDisabled}
                    aria-label={`Compare ${antibiotic.name}`}
                    onChange={() => toggleCompare(antibiotic)}
                  />
                  <span>+ Compare</span>
                </label>
              </li>
            )
          })}
      </ul>
      {!isLoading && error === null && visibleAntibiotics.length === 0 && (
        <div className="entity-browser-empty">
          <Typography variant="body-small">
            {showSelectedOnly ? 'No selected antibiotics.' : 'No matching antibiotics.'}
          </Typography>
          <Typography variant="body-small" className="entity-browser-muted">
            {showSelectedOnly
              ? 'Select an antibiotic below or turn off Selected only.'
              : 'Try another name or broaden the current filters.'}
          </Typography>
        </div>
      )}
    </div>
  )
}

export default AntibioticExplorerPanel
