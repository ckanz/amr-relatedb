import { useState } from 'react'
import { Banner, TextButton } from '@neo4j-ndl/react'
import { HIERARCHICAL_NODE_LIMIT } from '../../graph/layoutConstants'
import type { LayoutMode } from '../../types/amr'

interface HierarchicalLimitNoticeProps {
  nodeCount: number
  onLayoutChange: (layout: LayoutMode) => void
}

export function HierarchicalLimitNotice({
  nodeCount,
  onLayoutChange,
}: HierarchicalLimitNoticeProps) {
  const [isDismissed, setIsDismissed] = useState(false)

  if (isDismissed) {
    return null
  }

  return (
    <Banner
      variant="info"
      hasIcon
      isCloseable
      htmlAttributes={{ role: 'status' }}
      onClose={() => setIsDismissed(true)}
    >
      <Banner.Description>
        Hierarchical layout is paused above {HIERARCHICAL_NODE_LIMIT} nodes. This graph has{' '}
        {nodeCount} nodes, so force-directed layout is being used.
      </Banner.Description>
      <Banner.Actions>
        <TextButton size="small" onClick={() => onLayoutChange('circular')}>
          Switch to circular
        </TextButton>
      </Banner.Actions>
    </Banner>
  )
}
