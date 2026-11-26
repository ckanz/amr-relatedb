import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import {
  getAtlasDimensionCounts,
  getAtlasDirectory,
  type AtlasDimension,
  type AtlasDimensionCounts,
  type AtlasDirectoryPage,
  type AtlasSortKey,
} from '../db/atlasQueries'
import type { QueryFilters } from '../types/amr'

const FILTER_DEBOUNCE_MS = 200

interface UseAtlasDirectoryOptions {
  filters: QueryFilters
  isReady: boolean
}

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

/**
 * Owns Atlas controls, debounced text filtering, directory/count requests, and keyed
 * pagination. Response keys and effect cleanup prevent stale requests from replacing
 * current state; `maxNodes` affects card queries but deliberately not directory keys.
 */
export function useAtlasDirectory({ filters, isReady }: UseAtlasDirectoryOptions) {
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
  // A page belongs to the exact directory inputs that produced it. New inputs start
  // at page one without an intermediate render requesting the previous key's page.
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

  const goToPage = useCallback(
    (page: number) => dispatchPage({ key: directoryKey, page }),
    [directoryKey],
  )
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

  return {
    dimension,
    setDimension,
    sortBy,
    setSortBy,
    searchInput,
    setSearchInput,
    pageSize,
    setPageSize,
    queryFilters,
    counts,
    directory,
    isLoading,
    directoryError,
    currentPage: directory?.page ?? requestedPage,
    totalPages: directory?.totalPages ?? 0,
    totalCount: directory?.totalCount ?? 0,
    currentPageSize: directory?.pageSize ?? pageSize,
    goToPage,
  }
}
