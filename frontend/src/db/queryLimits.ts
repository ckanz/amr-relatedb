import type { MaxNodesOption } from '../types/amr'

/** Per-operation row budgets derived from the user's maximum-node preference. */
export interface QueryLimits {
  search: number
  expansion: number
  hubs: number
  pathway: number
}

const QUERY_LIMITS: Record<MaxNodesOption, QueryLimits> = {
  100: { search: 40, expansion: 50, hubs: 80, pathway: 50 },
  250: { search: 100, expansion: 125, hubs: 200, pathway: 125 },
  500: { search: 200, expansion: 250, hubs: 400, pathway: 250 },
  1000: { search: 400, expansion: 500, hubs: 800, pathway: 500 },
}

/** Returns the row budgets for a supported option, rejecting invalid runtime values. */
export function queryLimits(maxNodes: MaxNodesOption): QueryLimits {
  if (!Object.hasOwn(QUERY_LIMITS, maxNodes)) {
    throw new RangeError(`Unsupported maximum nodes option: ${String(maxNodes)}`)
  }

  return QUERY_LIMITS[maxNodes]
}
