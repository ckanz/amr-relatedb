import { Banner } from '@neo4j-ndl/react'
import type { NodeExpansionApi } from '../../hooks/useNodeExpansion'
import { MAX_PINNED_PATHOGENS } from '../../graph/pathogenAnchors'
import type { LayoutMode } from '../../types/amr'
import { HierarchicalLimitNotice } from './HierarchicalLimitNotice'

interface GraphNoticesProps {
  layout: LayoutMode
  nodeCount: number
  isHierarchicalLimited: boolean
  isPinningPaused?: boolean
  useWebGL: boolean
  initializationError: Error | null
  onDismissInitializationError: () => void
  expansion: NodeExpansionApi
  onLayoutChange: (layout: LayoutMode) => void
}

export function GraphNotices({
  layout,
  nodeCount,
  isHierarchicalLimited,
  isPinningPaused = false,
  useWebGL,
  initializationError,
  onDismissInitializationError,
  expansion,
  onLayoutChange,
}: GraphNoticesProps) {
  if (
    !useWebGL &&
    !isHierarchicalLimited &&
    !isPinningPaused &&
    initializationError === null &&
    expansion.error === null &&
    expansion.truncationNotice === null
  ) {
    return null
  }

  return (
    <div className="graph-notices">
      {isHierarchicalLimited && (
        <HierarchicalLimitNotice
          key={`${layout}:${nodeCount}`}
          nodeCount={nodeCount}
          onLayoutChange={onLayoutChange}
        />
      )}
      {isPinningPaused && (
        <Banner variant="info" hasIcon htmlAttributes={{ role: 'status' }}>
          Pinning pauses above {MAX_PINNED_PATHOGENS} bacteria, so they are free to move.
        </Banner>
      )}
      {useWebGL && (
        <Banner variant="info" hasIcon htmlAttributes={{ role: 'status' }}>
          Large-graph mode hides labels to keep navigation smooth. Select a node to inspect it.
        </Banner>
      )}
      {initializationError !== null && (
        <Banner variant="danger" isAlert isCloseable hasIcon onClose={onDismissInitializationError}>
          Graph rendering failed: {initializationError.message}
        </Banner>
      )}
      {expansion.error !== null && (
        <Banner variant="danger" isAlert isCloseable hasIcon onClose={expansion.dismissError}>
          Expanding neighbors failed: {expansion.error}
        </Banner>
      )}
      {expansion.truncationNotice !== null && (
        <Banner
          variant="info"
          isCloseable
          hasIcon
          htmlAttributes={{ role: 'status' }}
          onClose={expansion.dismissTruncationNotice}
        >
          {expansion.truncationNotice}
        </Banner>
      )}
    </div>
  )
}
