import { UNLIMITED_ROWS } from '../db/queryLimits'
import type { QueryFilters } from '../types/amr'

/**
 * Arguments for one host `expand_node` call. `limit` is absent when the
 * requested row budget is `UNLIMITED_ROWS` (the app's "Max" tier): the server
 * treats an omitted limit as no row cap, and its 0-100 validation would reject
 * the sentinel value. A finite budget is sent as-is.
 */
export function expansionRequestArguments(
  nodeId: string,
  filters: QueryFilters,
  limit: number,
): {
  nodeId: string
  priorityOnly: boolean
  minPrevalence: number
  includeStrictVariants: boolean
  limit?: number
} {
  return {
    nodeId,
    priorityOnly: filters.priorityOnly,
    minPrevalence: filters.minPrevalence,
    includeStrictVariants: filters.includeStrictVariants,
    ...(limit === UNLIMITED_ROWS ? {} : { limit }),
  }
}
