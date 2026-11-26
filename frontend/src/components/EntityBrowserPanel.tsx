import { useMemo, useState } from 'react'
import {
  Banner,
  SegmentedControl,
  Skeleton,
  TextInput,
  Typography,
} from '@neo4j-ndl/react'
import { MagnifyingGlassOutlineIcon } from '@neo4j-ndl/react/icons'
import {
  listBrowseEntities,
  type BrowseDimension,
  type BrowseEntity,
} from '../db/browseQueries'
import { useAsyncResource } from '../hooks/useAsyncResource'
import type { QueryFilters } from '../types/amr'

const DIMENSIONS: { value: BrowseDimension; label: string }[] = [
  { value: 'Pathogen', label: 'Pathogens' },
  { value: 'DrugClass', label: 'Drug Classes' },
  { value: 'Mechanism', label: 'Mechanisms' },
]

const DIMENSION_NAMES: Record<BrowseDimension, string> = {
  Pathogen: 'pathogens',
  DrugClass: 'drug classes',
  Mechanism: 'mechanisms',
}

const DIMENSION_SINGULAR_NAMES: Record<BrowseDimension, string> = {
  Pathogen: 'pathogen',
  DrugClass: 'drug class',
  Mechanism: 'mechanism',
}

export interface EntityBrowserPanelProps {
  filters: QueryFilters
  disabled: boolean
  onSelectEntity: (entity: BrowseEntity) => void
}

export function EntityBrowserPanel({
  filters,
  disabled,
  onSelectEntity,
}: EntityBrowserPanelProps) {
  const [dimension, setDimension] = useState<BrowseDimension>('Pathogen')
  const [filterText, setFilterText] = useState('')
  const { data, isLoading, error } = useAsyncResource(
    () => listBrowseEntities(dimension, filters),
    [dimension, filters],
  )
  const entities = useMemo(() => data ?? [], [data])

  const visibleEntities = useMemo(() => {
    const normalizedFilter = filterText.trim().toLowerCase()
    if (normalizedFilter === '') {
      return entities
    }

    return entities.filter((entity) =>
      entity.name.toLowerCase().includes(normalizedFilter),
    )
  }, [entities, filterText])
  const dimensionName = DIMENSION_NAMES[dimension]
  const matchingDimensionName =
    visibleEntities.length === 1 ? DIMENSION_SINGULAR_NAMES[dimension] : dimensionName

  return (
    <div className="entity-browser entity-browser-panel">
      <SegmentedControl<BrowseDimension>
        size="small"
        selected={dimension}
        onChange={setDimension}
        className="entity-browser-dimensions"
        htmlAttributes={{ 'aria-label': 'Entity type' }}
      >
        {DIMENSIONS.map(({ value, label }) => (
          <SegmentedControl.Item key={value} value={value} isDisabled={disabled}>
            {label}
          </SegmentedControl.Item>
        ))}
      </SegmentedControl>
      <TextInput
        label="Filter entities"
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
        {visibleEntities.length} matching {matchingDimensionName}
      </Typography>
      {error !== null && !isLoading && (
        <Banner variant="danger" isAlert hasIcon>
          Unable to load {dimensionName}: {error}
        </Banner>
      )}
      <ul className="entity-browser-list" aria-label={`Browse ${dimension}`}>
        {isLoading && (
          <li className="entity-browser-loading" role="status">
            <Skeleton width="100%" height="2.5rem" />
            <span>Loading {dimensionName}…</span>
          </li>
        )}
        {!isLoading &&
          error === null &&
          visibleEntities.map((entity) => (
            <li key={entity.id}>
              <button
                type="button"
                className="entity-browser-item"
                disabled={disabled}
                onClick={() => onSelectEntity(entity)}
              >
                <span className="entity-browser-item-heading">
                  <span className="entity-browser-item-name">{entity.name}</span>
                  {entity.isPriority && (
                    <span
                      className="entity-browser-priority"
                      title="Priority pathogen"
                      aria-label="Priority pathogen"
                    >
                      ★
                    </span>
                  )}
                </span>
                <span className="entity-browser-item-metadata">
                  <span className="entity-browser-badge">
                    {entity.geneCount} {entity.geneCount === 1 ? 'gene' : 'genes'}
                  </span>
                  <Typography as="span" variant="body-small" className="entity-browser-muted">
                    {entity.plasmidBorneCount} plasmid-borne
                  </Typography>
                </span>
              </button>
            </li>
          ))}
      </ul>
      {!isLoading && error === null && visibleEntities.length === 0 && (
        <div className="entity-browser-empty">
          <Typography variant="body-small">No matching {dimensionName}.</Typography>
          <Typography variant="body-small" className="entity-browser-muted">
            Try another name or broaden the current filters.
          </Typography>
        </div>
      )}
    </div>
  )
}

export default EntityBrowserPanel
