import { useCallback, useRef, useState } from 'react'
import { expandNodeNeighborhood } from '../db/queries'
import { queryLimits } from '../db/queryLimits'
import type { QueryFilters } from '../types/amr'
import type { GraphStateApi } from './useGraphState'

export const EXPANSION_LIMIT = 50

export function truncationMessage(displayName: string, limit = EXPANSION_LIMIT): string {
  return `More neighbors exist for ${displayName}. Only the first ${limit} relationships were added.`
}

/**
 * Single expansion path shared by canvas double-click and the inspector's
 * "Expand Neighbors" button, so both merge results, report truncation, surface
 * errors, and ignore results that arrive after the canvas was cleared.
 */
export function useNodeExpansion(
  graphState: GraphStateApi,
  filters: QueryFilters,
  onQueryElapsed: (elapsedMs: number) => void,
) {
  const { nodes, merge } = graphState
  const generationRef = useRef(0)
  const [expandingIds, setExpandingIds] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [truncationNotice, setTruncationNotice] = useState<string | null>(null)

  const expand = useCallback(
    (nodeId: string) => {
      const node = nodes.get(nodeId)
      if (node === undefined) {
        setError(`Cannot expand unknown node: ${nodeId}`)
        return
      }

      const generation = generationRef.current
      const expansionLimit = queryLimits(filters.maxNodes).expansion
      setError(null)
      setTruncationNotice(null)
      setExpandingIds((current) => new Set(current).add(nodeId))

      void expandNodeNeighborhood(node.id, node.label, filters, expansionLimit)
        .then((result) => {
          if (generationRef.current !== generation) {
            return
          }

          merge(result.data)
          onQueryElapsed(result.elapsedMs)
          if (result.truncated) {
            const name = node.properties.name
            setTruncationNotice(
              truncationMessage(typeof name === 'string' ? name : node.id, expansionLimit),
            )
          }
        })
        .catch((expansionError: unknown) => {
          if (generationRef.current === generation) {
            setError(
              expansionError instanceof Error ? expansionError.message : String(expansionError),
            )
          }
        })
        .finally(() => {
          setExpandingIds((current) => {
            const next = new Set(current)
            next.delete(nodeId)
            return next
          })
        })
    },
    [filters, merge, nodes, onQueryElapsed],
  )

  const invalidate = useCallback(() => {
    generationRef.current += 1
    setError(null)
    setTruncationNotice(null)
  }, [])

  const dismissError = useCallback(() => setError(null), [])
  const dismissTruncationNotice = useCallback(() => setTruncationNotice(null), [])

  return {
    expand,
    invalidate,
    expandingIds,
    error,
    truncationNotice,
    dismissError,
    dismissTruncationNotice,
  }
}

export type NodeExpansionApi = ReturnType<typeof useNodeExpansion>
