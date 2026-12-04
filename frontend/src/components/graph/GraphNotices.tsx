import { Banner } from '@neo4j-ndl/react'
import type { NodeExpansionApi } from '../../hooks/useNodeExpansion'
import { MAX_PINNED_PATHOGENS } from '../../graph/pathogenAnchors'

interface GraphNoticesProps {
  isPinningPaused?: boolean
  initializationError: Error | null
  onDismissInitializationError: () => void
  expansion: NodeExpansionApi
}

export function GraphNotices({
  isPinningPaused = false,
  initializationError,
  onDismissInitializationError,
  expansion,
}: GraphNoticesProps) {
  if (
    !isPinningPaused &&
    initializationError === null &&
    expansion.error === null &&
    expansion.truncationNotice === null
  ) {
    return null
  }

  return (
    <div className="graph-notices">
      {isPinningPaused && (
        <Banner variant="info" hasIcon htmlAttributes={{ role: 'status' }}>
          Pinning pauses above {MAX_PINNED_PATHOGENS} bacteria, so they are free to move.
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
