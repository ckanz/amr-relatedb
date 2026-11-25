import type { QueryFilters } from '../types/amr'

export function toQueryParams(filters: QueryFilters): Record<string, unknown> {
  return {
    priorityOnly: filters.priorityOnly,
    minPrevalence: filters.minPrevalence,
    includeStrictVariants: filters.includeStrictVariants,
  }
}
