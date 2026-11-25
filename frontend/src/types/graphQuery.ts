import type { GraphData } from './amr'

/** Shared result contract for browser queries and MCP server-tool responses. */
export interface GraphQueryResult {
  data: GraphData
  truncated: boolean
  elapsedMs: number
}
