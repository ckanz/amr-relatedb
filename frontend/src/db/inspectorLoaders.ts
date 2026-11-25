import type { InspectorLoaders } from '../types/inspector'
import { getNodeDetails, getPrevalenceBreakdown } from './queries'

export const relateInspectorLoaders: InspectorLoaders = {
  loadDetails: getNodeDetails,
  loadBreakdown: getPrevalenceBreakdown,
}
