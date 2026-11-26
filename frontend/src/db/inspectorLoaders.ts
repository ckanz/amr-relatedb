import type { InspectorLoaders } from '../types/inspector'
import { getNodeDetails, getPrevalenceBreakdown } from './queries'

/** Inspector data loaders backed by the in-browser Relate database. */
export const relateInspectorLoaders: InspectorLoaders = {
  loadDetails: getNodeDetails,
  loadBreakdown: getPrevalenceBreakdown,
}
