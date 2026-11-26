import { Skeleton, Typography } from '@neo4j-ndl/react'
import type {
  AtlasDimension,
  AtlasDirectoryPage,
  AtlasHubSummary,
} from '../../db/atlasQueries'
import type { QueryFilters } from '../../types/amr'
import { AtlasCard } from '../AtlasCard'

interface AtlasDirectoryGridProps {
  dimension: AtlasDimension
  directory: AtlasDirectoryPage | null
  filters: QueryFilters
  isReady: boolean
  isLoading: boolean
  error: string | null
  pageSize: number
  onSelectHub: (summary: AtlasHubSummary) => void
}

export function AtlasDirectoryGrid({
  dimension,
  directory,
  filters,
  isReady,
  isLoading,
  error,
  pageSize,
  onSelectHub,
}: AtlasDirectoryGridProps) {
  if (!isReady) {
    return (
      <div className="atlas-state" role="status">
        Preparing the Atlas. Controls will be enabled when the database is ready.
      </div>
    )
  }

  if (isLoading) {
    return (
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
    )
  }

  if (error !== null) {
    return (
      <div className="atlas-state atlas-error" role="alert">
        Unable to load Atlas hubs: {error}
      </div>
    )
  }

  if (directory === null) {
    return null
  }

  if (directory.totalCount === 0) {
    return (
      <div className="atlas-state atlas-empty-state" role="status">
        <Typography as="h3" variant="subheading-medium">
          No hubs found
        </Typography>
        <Typography variant="body-small">
          No hubs match the current filters or search. Try clearing the quick filter or broadening
          the current filters.
        </Typography>
      </div>
    )
  }

  return (
    <div className="atlas-grid" aria-label={`${dimension} hubs`}>
      {directory.items.map((summary) => (
        <AtlasCard
          key={summary.id}
          summary={summary}
          filters={filters}
          onSelectHub={onSelectHub}
        />
      ))}
    </div>
  )
}
