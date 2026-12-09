import { Banner } from '@neo4j-ndl/react'
import type { NodeExpansionApi } from '../../hooks/useNodeExpansion'

interface GraphNoticesProps {
  initializationError: Error | null
  onDismissInitializationError: () => void
  expansion: NodeExpansionApi
}

export function GraphNotices({
  initializationError,
  onDismissInitializationError,
  expansion,
}: GraphNoticesProps) {
  if (
    initializationError === null &&
    expansion.error === null &&
    expansion.truncationNotice === null
  ) {
    return null
  }

  return (
    <div className="graph-notices">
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
