import { Tabs } from '@neo4j-ndl/react'
import type { AtlasDimension, AtlasHubSummary } from '../db/atlasQueries'
import { useAtlasDirectory } from '../hooks/useAtlasDirectory'
import type { QueryFilters } from '../types/amr'
import { AtlasDirectoryGrid } from './atlas/AtlasDirectoryGrid'
import { AtlasPagination } from './atlas/AtlasPagination'
import { AtlasToolbar } from './atlas/AtlasToolbar'

const DIMENSIONS: { id: AtlasDimension; label: string }[] = [
  { id: 'Pathogen', label: 'Pathogens' },
  { id: 'DrugClass', label: 'Drug Classes' },
  { id: 'Mechanism', label: 'Mechanisms' },
]

export interface AtlasViewProps {
  filters: QueryFilters
  isReady: boolean
  onSelectHub: (summary: AtlasHubSummary) => void
  disableWebWorkers?: boolean
}

export function AtlasView({ filters, isReady, onSelectHub, disableWebWorkers }: AtlasViewProps) {
  const {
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
    currentPage,
    totalPages,
    totalCount,
    currentPageSize,
    goToPage,
  } = useAtlasDirectory({ filters, isReady })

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
        <AtlasToolbar
          isReady={isReady}
          searchInput={searchInput}
          sortBy={sortBy}
          pageSize={pageSize}
          onSearchChange={setSearchInput}
          onSortChange={setSortBy}
          onPageSizeChange={setPageSize}
          disableWebWorkers={disableWebWorkers}
        />
        <AtlasDirectoryGrid
          dimension={dimension}
          directory={directory}
          filters={queryFilters}
          isReady={isReady}
          isLoading={isLoading}
          error={directoryError}
          pageSize={pageSize}
          onSelectHub={onSelectHub}
        />
        <AtlasPagination
          isReady={isReady}
          isLoading={isLoading}
          currentPage={currentPage}
          totalPages={totalPages}
          totalCount={totalCount}
          pageSize={currentPageSize}
          itemCount={directory?.items.length ?? 0}
          onPageChange={goToPage}
        />
      </Tabs.TabPanel>
    </section>
  )
}

export default AtlasView
