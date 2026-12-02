import { Flex, ReadOnlyTag, Typography } from '@neo4j-ndl/react'
import { getActiveViewTitle, type ActiveQuery } from '../queryPresets'
import type { ViewMode } from './TopNavBar'

interface WorkspaceHeadingProps {
  /** `null` while the landing view is still being resolved. */
  activeQuery: ActiveQuery | null
  viewMode: ViewMode
  nodeCount: number
  relationshipCount: number
  /** Nodes shown after display-layer toggles; omit when nothing is projected away. */
  visibleNodeCount?: number
  /** Relationships shown after display-layer toggles; omit when nothing is projected away. */
  visibleRelationshipCount?: number
}

function countLabel(visible: number, loaded: number, singular: string, plural: string): string {
  const noun = (count: number) => (count === 1 ? singular : plural)
  return visible < loaded
    ? `${visible} ${noun(visible)} visible · ${loaded} loaded`
    : `${loaded} ${noun(loaded)}`
}

export function WorkspaceHeading({
  activeQuery,
  viewMode,
  nodeCount,
  relationshipCount,
  visibleNodeCount = nodeCount,
  visibleRelationshipCount = relationshipCount,
}: WorkspaceHeadingProps) {
  return (
    <Flex
      flexDirection="row"
      alignItems="center"
      justifyContent="space-between"
      flexWrap="wrap"
      gap="16"
      className="workspace-heading"
    >
      <Flex gap="4">
        <Typography variant="label" className="workspace-eyebrow">
          CURRENT VIEW
        </Typography>
        <Typography as="h2" variant="title-3">
          {viewMode === 'atlas'
            ? 'Atlas'
            : activeQuery === null
              ? 'Loading view…'
              : getActiveViewTitle(activeQuery)}
        </Typography>
        <Typography variant="body-small" className="workspace-description">
          {viewMode === 'atlas'
            ? 'Browse and compare resistance hubs across the CARD knowledge graph.'
            : 'Select a node to inspect it. Double-click to reveal its neighborhood.'}
        </Typography>
      </Flex>
      {viewMode === 'canvas' && (
        <Flex flexDirection="row" alignItems="center" gap="8" className="workspace-summary">
          <ReadOnlyTag size="small">
            {countLabel(visibleNodeCount, nodeCount, 'node', 'nodes')}
          </ReadOnlyTag>
          <ReadOnlyTag size="small">
            {countLabel(
              visibleRelationshipCount,
              relationshipCount,
              'relationship',
              'relationships',
            )}
          </ReadOnlyTag>
        </Flex>
      )}
    </Flex>
  )
}
