import { useEffect, useMemo, useReducer, useState } from 'react'
import {
  Flex,
  OutlinedButton,
  Select,
  Skeleton,
  Tabs,
  TextInput,
  Typography,
} from '@neo4j-ndl/react'
import { MagnifyingGlassOutlineIcon } from '@neo4j-ndl/react/icons'
import {
  getAtlasDimensionCounts,
  getAtlasDirectory,
  type AtlasDimension,
  type AtlasDimensionCounts,
  type AtlasDirectoryPage,
  type AtlasHubSummary,
  type AtlasSortKey,
} from '../db/atlasQueries'
import type { QueryFilters } from '../types/amr'
import { AtlasCard } from './AtlasCard'

const FILTER_DEBOUNCE_MS = 200
const DIMENSIONS: { id: AtlasDimension; label: string }[] = [
  { id: 'Pathogen', label: 'Pathogens' },
  { id: 'DrugClass', label: 'Drug Classes' },
  { id: 'Mechanism', label: 'Mechanisms' },
]

interface SelectOption<Value> {
  value: Value
  label: string
}

const SORT_OPTIONS: SelectOption<AtlasSortKey>[] = [
  { value: 'geneCount', label: 'Most resistance genes' },
  { value: 'plasmidCount', label: 'Most plasmid-borne' },
  { value: 'name', label: 'Name (A–Z)' },
]
const PAGE_SIZE_OPTIONS: SelectOption<number>[] = [
  { value: 12, label: '12 per page' },
  { value: 24, label: '24 per page' },
]

export interface AtlasViewProps {
  filters: QueryFilters
  isReady: boolean
  onSelectHub: (summary: AtlasHubSummary) => void
}

// Directory and count state stay keyed here: directory responses can clamp the
// requested page, and stale data must not be confused with a different key.
interface PageState {
  key: string
  page: number
}

type DirectoryState =
  | { status: 'loading'; key: string }
  | { status: 'success'; key: string; directory: AtlasDirectoryPage }
  | { status: 'error'; key: string; message: string }

type DirectoryAction =
  | { type: 'start'; key: string }
  | { type: 'success'; key: string; directory: AtlasDirectoryPage }
  | { type: 'failure'; key: string; message: string }

type CountsState =
  | { status: 'loading'; key: string }
  | { status: 'success'; key: string; counts: AtlasDimensionCounts }
  | { status: 'error'; key: string }

type CountsAction =
  | { type: 'start'; key: string }
  | { type: 'success'; key: string; counts: AtlasDimensionCounts }
  | { type: 'failure'; key: string }

function pageReducer(state: PageState, next: PageState): PageState {
  return state.key === next.key && state.page === next.page ? state : next
}

function directoryReducer(state: DirectoryState, action: DirectoryAction): DirectoryState {
  switch (action.type) {
    case 'start':
      return state.status === 'loading' && state.key === action.key
        ? state
        : { status: 'loading', key: action.key }
    case 'success':
      return { status: 'success', key: action.key, directory: action.directory }
    case 'failure':
      return { status: 'error', key: action.key, message: action.message }
  }
}

function countsReducer(state: CountsState, action: CountsAction): CountsState {
  switch (action.type) {
    case 'start':
      return state.status === 'loading' && state.key === action.key
        ? state
        : { status: 'loading', key: action.key }
    case 'success':
      return { status: 'success', key: action.key, counts: action.counts }
    case 'failure':
      return { status: 'error', key: action.key }
  }
}

export function AtlasView({ filters, isReady, onSelectHub }: AtlasViewProps) {
  const [dimension, setDimension] = useState<AtlasDimension>('Pathogen')
  const [sortBy, setSortBy] = useState<AtlasSortKey>('geneCount')
  const [searchInput, setSearchInput] = useState('')
  const [filterText, setFilterText] = useState('')
  const [pageSize, setPageSize] = useState(12)
  const [pageState, dispatchPage] = useReducer(pageReducer, { key: '', page: 1 })
  const [directoryState, dispatchDirectory] = useReducer(directoryReducer, {
    status: 'loading',
    key: '',
  })
  const [countsState, dispatchCounts] = useReducer(countsReducer, {
    status: 'loading',
    key: '',
  })

  const { priorityOnly, minPrevalence, includeStrictVariants, maxNodes } = filters
  const queryFilters = useMemo<QueryFilters>(
    () => ({ priorityOnly, minPrevalence, includeStrictVariants, maxNodes }),
    [priorityOnly, minPrevalence, includeStrictVariants, maxNodes],
  )
  const filtersKey = JSON.stringify([priorityOnly, minPrevalence, includeStrictVariants])
  const directoryKey = JSON.stringify([
    dimension,
    sortBy,
    filterText,
    pageSize,
    priorityOnly,
    minPrevalence,
    includeStrictVariants,
  ])
  const requestedPage = pageState.key === directoryKey ? pageState.page : 1

  useEffect(() => {
    const nextFilterText = searchInput.trim()
    if (!isReady || nextFilterText === filterText) {
      return
    }

    const timeout = window.setTimeout(
      () => setFilterText(nextFilterText),
      FILTER_DEBOUNCE_MS,
    )
    return () => window.clearTimeout(timeout)
  }, [filterText, isReady, searchInput])

  useEffect(() => {
    dispatchPage({ key: directoryKey, page: requestedPage })
    dispatchDirectory({ type: 'start', key: directoryKey })
    if (!isReady) {
      return
    }

    let active = true
    void getAtlasDirectory(dimension, queryFilters, {
      sortBy,
      page: requestedPage,
      pageSize,
      filterText,
    })
      .then((directory) => {
        if (active) {
          dispatchDirectory({ type: 'success', key: directoryKey, directory })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          dispatchDirectory({
            type: 'failure',
            key: directoryKey,
            message: error instanceof Error ? error.message : String(error),
          })
        }
      })

    return () => {
      active = false
    }
  }, [
    dimension,
    directoryKey,
    filterText,
    isReady,
    pageSize,
    queryFilters,
    requestedPage,
    sortBy,
  ])

  useEffect(() => {
    dispatchCounts({ type: 'start', key: filtersKey })
    if (!isReady) {
      return
    }

    let active = true
    void getAtlasDimensionCounts(queryFilters)
      .then((counts) => {
        if (active) {
          dispatchCounts({ type: 'success', key: filtersKey, counts })
        }
      })
      .catch(() => {
        if (active) {
          dispatchCounts({ type: 'failure', key: filtersKey })
        }
      })

    return () => {
      active = false
    }
  }, [filtersKey, isReady, queryFilters])

  const directory =
    directoryState.status === 'success' && directoryState.key === directoryKey
      ? directoryState.directory
      : null
  const isLoading = directoryState.key !== directoryKey || directoryState.status === 'loading'
  const directoryError =
    directoryState.status === 'error' && directoryState.key === directoryKey
      ? directoryState.message
      : null
  const counts =
    countsState.status === 'success' && countsState.key === filtersKey
      ? countsState.counts
      : null
  const currentPage = directory?.page ?? requestedPage
  const totalPages = directory?.totalPages ?? 0
  const totalCount = directory?.totalCount ?? 0
  const currentPageSize = directory?.pageSize ?? pageSize
  const firstItem = totalCount === 0 ? 0 : (currentPage - 1) * currentPageSize + 1
  const lastItem = totalCount === 0 ? 0 : firstItem + (directory?.items.length ?? 0) - 1
  const selectedSort = SORT_OPTIONS.find((option) => option.value === sortBy) ?? SORT_OPTIONS[0]
  const selectedPageSize =
    PAGE_SIZE_OPTIONS.find((option) => option.value === pageSize) ?? PAGE_SIZE_OPTIONS[0]

  return (
    <section className="atlas-view" aria-label="AMR Atlas">
      <Tabs<AtlasDimension>
        value={dimension}
        onChange={setDimension}
        size="small"
        onBackground="default"
        className="atlas-dimension-tabs"
        htmlAttributes={{ 'aria-label': 'Atlas hub dimensions' }}
      >
        {DIMENSIONS.map(({ id, label }) => (
          <Tabs.Tab
            key={id}
            id={id}
            isDisabled={!isReady}
            trailingContent={<Tabs.Badge>{counts?.[id] ?? '—'}</Tabs.Badge>}
          >
            {label}
          </Tabs.Tab>
        ))}
      </Tabs>

      <Tabs.TabPanel value={dimension} tabId={dimension} className="atlas-directory-panel">
        <div className="atlas-toolbar">
          <TextInput
            label="Filter hub names"
            placeholder="Quick filter…"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            isDisabled={!isReady}
            isClearable
            isFluid
            size="small"
            leadingElement={<MagnifyingGlassOutlineIcon />}
          />
          <Select<SelectOption<AtlasSortKey>>
            type="select"
            label="Sort by"
            size="small"
            isDisabled={!isReady}
            selectProps={{
              options: SORT_OPTIONS,
              value: selectedSort,
              isSearchable: false,
              onChange: (option) => {
                if (option !== null) {
                  setSortBy(option.value)
                }
              },
            }}
          />
          <Select<SelectOption<number>>
            type="select"
            label="Per page"
            size="small"
            isDisabled={!isReady}
            selectProps={{
              options: PAGE_SIZE_OPTIONS,
              value: selectedPageSize,
              isSearchable: false,
              onChange: (option) => {
                if (option !== null) {
                  setPageSize(option.value)
                }
              },
            }}
          />
        </div>

        {!isReady && (
          <div className="atlas-state" role="status">
            Preparing the Atlas. Controls will be enabled when the database is ready.
          </div>
        )}
        {isReady && isLoading && (
          <div
            className="atlas-grid atlas-grid-loading"
            role="status"
            aria-label="Loading Atlas hubs"
          >
            {Array.from({ length: pageSize }, (_, index) => (
              <div className="atlas-skeleton-card" key={index}>
                <Skeleton width="100%" height="100%" />
              </div>
            ))}
          </div>
        )}
        {isReady && directoryError !== null && (
          <div className="atlas-state atlas-error" role="alert">
            Unable to load Atlas hubs: {directoryError}
          </div>
        )}
        {isReady && directory !== null && !isLoading && (
          <>
            {directory.totalCount === 0 ? (
              <div className="atlas-state atlas-empty-state">
                <Typography as="h3" variant="subheading-medium">
                  No hubs found
                </Typography>
                <Typography variant="body-small">
                  No hubs match the current filters or search. Try clearing the quick filter or
                  broadening the current filters.
                </Typography>
              </div>
            ) : (
              <div className="atlas-grid" aria-label={`${dimension} hubs`}>
                {directory.items.map((summary) => (
                  <AtlasCard
                    key={summary.id}
                    summary={summary}
                    filters={queryFilters}
                    onSelectHub={onSelectHub}
                  />
                ))}
              </div>
            )}
          </>
        )}

        <Flex
          flexDirection="row"
          alignItems="center"
          justifyContent="space-between"
          flexWrap="wrap"
          gap="12"
          className="atlas-footer"
        >
          <Typography variant="body-small" className="atlas-range">
            Showing {firstItem}–{lastItem} of {totalCount}
          </Typography>
          <Flex flexDirection="row" alignItems="center" gap="8" className="atlas-pagination">
            <OutlinedButton
              size="small"
              variant="neutral"
              isDisabled={!isReady || isLoading || currentPage <= 1}
              onClick={() => dispatchPage({ key: directoryKey, page: currentPage - 1 })}
            >
              Previous
            </OutlinedButton>
            <Typography variant="body-small" className="atlas-page-status">
              Page {currentPage} of {totalPages}
            </Typography>
            <OutlinedButton
              size="small"
              variant="neutral"
              isDisabled={!isReady || isLoading || currentPage >= totalPages}
              onClick={() => dispatchPage({ key: directoryKey, page: currentPage + 1 })}
            >
              Next
            </OutlinedButton>
          </Flex>
        </Flex>
      </Tabs.TabPanel>
    </section>
  )
}

export default AtlasView
