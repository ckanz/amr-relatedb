import type { QueryFilters } from '../types/amr'

/**
 * Maps shared UI filters to Cypher parameters. `maxNodes` is deliberately omitted:
 * callers turn it into query-specific limits rather than sending it to Cypher.
 */
export function toQueryParams(filters: QueryFilters): Record<string, unknown> {
  return {
    priorityOnly: filters.priorityOnly,
    minPrevalence: filters.minPrevalence,
    includeStrictVariants: filters.includeStrictVariants,
  }
}
