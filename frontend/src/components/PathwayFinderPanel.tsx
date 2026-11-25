import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Banner, FilledButton, Select, Typography } from '@neo4j-ndl/react'
import {
  listBrowseEntities,
  type BrowseDimension,
  type BrowseEntity,
} from '../db/browseQueries'
import type { ActiveQuery } from '../queryPresets'
import type { QueryFilters } from '../types/amr'

export interface PathwaySelection {
  pathogenId: string
  drugClassId: string
  pathogenName: string
  drugClassName: string
}

export interface PathwaySummary {
  resistanceGenes: number
  mechanisms: number
}

export interface PathwayFinderPanelProps {
  filters: QueryFilters
  disabled: boolean
  activeQuery: ActiveQuery
  pathwayFound: boolean | null
  onTracePathway: (selection: PathwaySelection) => void
  pathwaySummary?: PathwaySummary | null
}

interface PathwayOption {
  value: string
  label: string
}

interface OptionsState {
  entities: BrowseEntity[]
  isLoading: boolean
  error: string | null
}

type OptionsAction =
  | { type: 'start' }
  | { type: 'success'; entities: BrowseEntity[] }
  | { type: 'failure'; message: string }

type SubmittedFiltersAction =
  | { type: 'clear' }
  | { type: 'set'; filters: QueryFilters }

const INITIAL_OPTIONS_STATE: OptionsState = {
  entities: [],
  isLoading: true,
  error: null,
}

function optionsReducer(_state: OptionsState, action: OptionsAction): OptionsState {
  switch (action.type) {
    case 'start':
      return INITIAL_OPTIONS_STATE
    case 'success':
      return { entities: action.entities, isLoading: false, error: null }
    case 'failure':
      return { entities: [], isLoading: false, error: action.message }
  }
}

function submittedFiltersReducer(
  _state: QueryFilters | null,
  action: SubmittedFiltersAction,
): QueryFilters | null {
  return action.type === 'clear' ? null : action.filters
}

function usePathwayOptions(dimension: BrowseDimension, filters: QueryFilters) {
  const [{ entities, isLoading, error }, dispatch] = useReducer(
    optionsReducer,
    INITIAL_OPTIONS_STATE,
  )
  const generationRef = useRef(0)

  useEffect(() => {
    const generation = ++generationRef.current
    dispatch({ type: 'start' })

    void listBrowseEntities(dimension, filters)
      .then((nextEntities) => {
        if (generationRef.current === generation) {
          dispatch({ type: 'success', entities: nextEntities })
        }
      })
      .catch((queryError: unknown) => {
        if (generationRef.current === generation) {
          dispatch({
            type: 'failure',
            message: queryError instanceof Error ? queryError.message : String(queryError),
          })
        }
      })

    return () => {
      if (generationRef.current === generation) {
        generationRef.current += 1
      }
    }
  }, [dimension, filters])

  const options = useMemo(
    () => entities.map((entity) => ({ value: entity.id, label: entity.name })),
    [entities],
  )

  return { options, isLoading, error }
}

function optionFromActiveQuery(
  activeQuery: ActiveQuery,
  dimension: 'pathogen' | 'drugClass',
): PathwayOption | null {
  if (activeQuery.type !== 'pathway') {
    return null
  }

  return dimension === 'pathogen'
    ? { value: activeQuery.pathogenId, label: activeQuery.pathogenName }
    : { value: activeQuery.drugClassId, label: activeQuery.drugClassName }
}

export function PathwayFinderPanel({
  filters,
  disabled,
  activeQuery,
  pathwayFound,
  onTracePathway,
  pathwaySummary = null,
}: PathwayFinderPanelProps) {
  const pathogens = usePathwayOptions('Pathogen', filters)
  const drugClasses = usePathwayOptions('DrugClass', filters)
  const [selectedPathogen, setSelectedPathogen] = useState<PathwayOption | null>(() =>
    optionFromActiveQuery(activeQuery, 'pathogen'),
  )
  const [selectedDrugClass, setSelectedDrugClass] = useState<PathwayOption | null>(() =>
    optionFromActiveQuery(activeQuery, 'drugClass'),
  )
  const [submittedFilters, dispatchSubmittedFilters] = useReducer(
    submittedFiltersReducer,
    activeQuery.type === 'pathway' ? filters : null,
  )
  const previousFiltersRef = useRef(filters)

  useEffect(() => {
    if (previousFiltersRef.current !== filters) {
      previousFiltersRef.current = filters
      dispatchSubmittedFilters({ type: 'clear' })
    }
  }, [filters])

  useEffect(() => {
    if (pathwayFound === null) {
      dispatchSubmittedFilters({ type: 'set', filters })
    }
  }, [filters, pathwayFound])

  const isCurrentPathway =
    activeQuery.type === 'pathway' &&
    selectedPathogen?.value === activeQuery.pathogenId &&
    selectedDrugClass?.value === activeQuery.drugClassId &&
    submittedFilters === filters
  const isLoading = pathogens.isLoading || drugClasses.isLoading
  const canSubmit =
    !disabled && !isLoading && selectedPathogen !== null && selectedDrugClass !== null

  const selectPathogen = (option: PathwayOption | null) => {
    setSelectedPathogen(option)
    dispatchSubmittedFilters({ type: 'clear' })
  }
  const selectDrugClass = (option: PathwayOption | null) => {
    setSelectedDrugClass(option)
    dispatchSubmittedFilters({ type: 'clear' })
  }
  const tracePathway = () => {
    if (!canSubmit) {
      return
    }

    dispatchSubmittedFilters({ type: 'set', filters })
    onTracePathway({
      pathogenId: selectedPathogen.value,
      drugClassId: selectedDrugClass.value,
      pathogenName: selectedPathogen.label,
      drugClassName: selectedDrugClass.label,
    })
  }

  return (
    <div className="pathway-finder-form pathway-finder-panel">
      <Typography variant="body-small" className="sidebar-description">
        Connect a pathogen to a drug class through the resistance genes it harbors.
      </Typography>
      <Select<PathwayOption>
        type="select"
        label="Pathogen"
        size="small"
        isDisabled={disabled || pathogens.isLoading}
        isFluid
        selectProps={{
          options: pathogens.options,
          value: selectedPathogen,
          isSearchable: true,
          isLoading: pathogens.isLoading,
          onChange: selectPathogen,
        }}
      />
      {pathogens.isLoading && (
        <Typography variant="body-small" htmlAttributes={{ role: 'status' }}>
          Loading pathogens…
        </Typography>
      )}
      {pathogens.error !== null && !pathogens.isLoading && (
        <Banner variant="danger" isAlert hasIcon>
          Unable to load pathogens: {pathogens.error}
        </Banner>
      )}
      <Select<PathwayOption>
        type="select"
        label="Drug class"
        size="small"
        isDisabled={disabled || drugClasses.isLoading}
        isFluid
        selectProps={{
          options: drugClasses.options,
          value: selectedDrugClass,
          isSearchable: true,
          isLoading: drugClasses.isLoading,
          onChange: selectDrugClass,
        }}
      />
      {drugClasses.isLoading && (
        <Typography variant="body-small" htmlAttributes={{ role: 'status' }}>
          Loading drug classes…
        </Typography>
      )}
      {drugClasses.error !== null && !drugClasses.isLoading && (
        <Banner variant="danger" isAlert hasIcon>
          Unable to load drug classes: {drugClasses.error}
        </Banner>
      )}
      <FilledButton size="small" isFluid isDisabled={!canSubmit} onClick={tracePathway}>
        Trace pathway
      </FilledButton>
      {pathwayFound === false && isCurrentPathway && (
        <Banner variant="info" hasIcon className="pathway-empty-notice">
          <Banner.Description>
            No resistance gene under the current filters bridges these two entities. Try a lower
            Minimum prevalence or turn off Priority pathogens only.
          </Banner.Description>
        </Banner>
      )}
      {pathwayFound === true && isCurrentPathway && pathwaySummary !== null && (
        <Typography variant="body-small" className="pathway-summary" aria-live="polite">
          {pathwaySummary.resistanceGenes} resistance genes · {pathwaySummary.mechanisms}{' '}
          mechanisms
        </Typography>
      )}
    </div>
  )
}

export default PathwayFinderPanel
