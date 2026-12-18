import { useMemo, useState } from 'react'
import { Banner, Skeleton, TextInput, Typography } from '@neo4j-ndl/react'
import { MagnifyingGlassOutlineIcon } from '@neo4j-ndl/react/icons'
import { getAtlasHubSummaries, type AtlasHubSummary } from '../db/directoryQueries'
import { compareIds, compareNames } from '../db/sorting'
import { NON_PRIORITY_PATHOGEN_COLOR } from '../graph/nvlStyling'
import { useAsyncResource } from '../hooks/useAsyncResource'
import {
  compareModifierLabel,
  hasCompareModifier,
  useModifierKey,
} from '../hooks/useModifierKey'
import type { ActiveQuery } from '../queryPresets'
import { LABEL_COLORS, type GraphNode, type QueryFilters } from '../types/amr'

type PathogensQuery = Extract<ActiveQuery, { type: 'pathogens' }>

interface SelectionEntry {
  id: string
  name: string
}

export interface PathogenExplorerPanelProps {
  filters: QueryFilters
  disabled: boolean
  /** Prevents successive toggles from overwriting a comparison query that is still pending. */
  isQuerying: boolean
  activeQuery: ActiveQuery | null
  /** Nodes loaded in the scene, used to keep compare ticks in sync with the canvas. */
  graphNodes: ReadonlyMap<string, GraphNode>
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

function sceneName(node: GraphNode): string {
  return typeof node.properties.name === 'string' && node.properties.name !== ''
    ? node.properties.name
    : node.id
}

/**
 * Pathogen-first entry point: click a bacterium to focus it, or tick "+ Compare" on any
 * number of cards to compare them side by side — there is no comparison cap. Selection is
 * derived from the actual scene rather than the last query, so Clear, Quick views, and
 * searches always leave the compare ticks reflecting what is rendered.
 */
export function PathogenExplorerPanel({
  filters,
  disabled,
  isQuerying,
  activeQuery,
  graphNodes,
  onQueryChange,
}: PathogenExplorerPanelProps) {
  const [filterText, setFilterText] = useState('')
  const [showSelectedOnly, setShowSelectedOnly] = useState(false)
  const modifierPressed = useModifierKey()
  const modifierLabel = compareModifierLabel()
  // `disabled` is true until the database is hydrated, so the load must wait for it.
  const { data, status, error } = useAsyncResource(
    () => getAtlasHubSummaries('Pathogen', filters),
    [filters],
    { disabled },
  )
  const isLoading = status === 'loading' || (status === 'idle' && disabled)
  const pathogens = useMemo(() => [...(data ?? [])].sort(comparePathogens), [data])

  const selection = useMemo<SelectionEntry[]>(() => {
    const sceneEntries = Array.from(graphNodes.values())
      .filter((node) => node.label === 'Pathogen')
      .map((node) => ({ id: node.id, name: sceneName(node) }))
    if (activeQuery?.type !== 'pathogens') {
      return sceneEntries
    }

    // Preserve the user's comparison order for pathogen queries, then include any other
    // pathogens introduced by a quick view, search, or expansion.
    const sceneById = new Map(sceneEntries.map((entry) => [entry.id, entry]))
    const ordered = activeQuery.pathogenIds
      .map((id) => sceneById.get(id))
      .filter((entry): entry is SelectionEntry => entry !== undefined)
    const orderedIds = new Set(ordered.map((entry) => entry.id))
    return [...ordered, ...sceneEntries.filter((entry) => !orderedIds.has(entry.id))]
  }, [activeQuery, graphNodes])
  const selectedIds = useMemo(() => new Set(selection.map((entry) => entry.id)), [selection])
  const visiblePathogens = useMemo(() => {
    const normalizedFilter = filterText.trim().toLowerCase()
    return pathogens.filter(
      (pathogen) =>
        (!showSelectedOnly || selectedIds.has(pathogen.id)) &&
        (normalizedFilter === '' || pathogen.name.toLowerCase().includes(normalizedFilter)),
    )
  }, [filterText, pathogens, selectedIds, showSelectedOnly])

  const emit = (next: SelectionEntry[]) => {
    const query: PathogensQuery = {
      type: 'pathogens',
      pathogenIds: next.map((entry) => entry.id),
      pathogenNames: next.map((entry) => entry.name),
    }
    onQueryChange(query)
  }

  const toggleCompare = (pathogen: SelectionEntry) => {
    if (selectedIds.has(pathogen.id)) {
      if (selection.length > 1) {
        emit(selection.filter((entry) => entry.id !== pathogen.id))
      }
    } else {
      emit([...selection, { id: pathogen.id, name: pathogen.name }])
    }
  }

  return (
    <div className="entity-browser pathogen-explorer-panel">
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
      <label className="pathogen-selected-filter">
        <input
          type="checkbox"
          checked={showSelectedOnly}
          disabled={disabled}
          aria-label="Show selected pathogens only"
          onChange={(event) => setShowSelectedOnly(event.target.checked)}
        />
        <span>Selected only</span>
      </label>
      <Typography variant="body-small" className="entity-browser-hint">
        Click a card to focus only it. Use + Compare or {modifierLabel}-click to add or remove.
      </Typography>
      <Typography variant="body-small" className="entity-browser-count" aria-live="polite">
        {visiblePathogens.length} matching{' '}
        {visiblePathogens.length === 1 ? 'pathogen' : 'pathogens'}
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
            const compareDisabled =
              disabled || isQuerying || (isSelected && selection.length === 1)
            return (
              <li key={pathogen.id} className="pathogen-row">
                <button
                  type="button"
                  className="entity-browser-item pathogen-row-focus"
                  disabled={disabled}
                  aria-current={isSelected ? 'true' : undefined}
                  data-modifier={modifierPressed && !isQuerying ? 'true' : undefined}
                  title={
                    modifierPressed
                      ? 'Add or remove from comparison'
                      : `Focus only this pathogen (${modifierLabel}-click to compare)`
                  }
                  onClick={(event) => {
                    if (hasCompareModifier(event)) {
                      // Like the + Compare checkbox, comparison waits for the running query.
                      if (!isQuerying) {
                        toggleCompare({ id: pathogen.id, name: pathogen.name })
                      }
                    } else {
                      emit([{ id: pathogen.id, name: pathogen.name }])
                    }
                  }}
                >
                  <span className="entity-browser-item-heading">
                    <span className="entity-browser-item-name">{pathogen.name}</span>
                  </span>
                  <span className="entity-browser-item-metadata">
                    <span
                      className="pathogen-priority-dot"
                      style={{
                        backgroundColor: pathogen.isPriority
                          ? LABEL_COLORS.Pathogen
                          : NON_PRIORITY_PATHOGEN_COLOR,
                      }}
                      role="img"
                      title={pathogen.isPriority ? 'Priority pathogen' : 'Non-priority pathogen'}
                      aria-label={
                        pathogen.isPriority ? 'Priority pathogen' : 'Non-priority pathogen'
                      }
                    />
                    <span className="pathogen-row-meta">
                      {pathogen.geneCount} {pathogen.geneCount === 1 ? 'gene' : 'genes'} ·{' '}
                      {pathogen.plasmidBorneCount} spreadable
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
          <Typography variant="body-small">
            {showSelectedOnly ? 'No selected pathogens.' : 'No matching pathogens.'}
          </Typography>
          <Typography variant="body-small" className="entity-browser-muted">
            {showSelectedOnly
              ? 'Select a pathogen below or turn off Selected only.'
              : 'Try another name or broaden the current filters.'}
          </Typography>
        </div>
      )}
    </div>
  )
}

export default PathogenExplorerPanel
