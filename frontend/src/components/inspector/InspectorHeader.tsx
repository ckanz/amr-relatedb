import { ReadOnlyTag, Typography } from '@neo4j-ndl/react'
import { LABEL_COLORS, type GraphNode, type NodeLabel } from '../../types/amr'
import type { NodeDetails } from '../../types/inspector'

interface InspectorHeaderProps {
  node: GraphNode | undefined
  harbors: NodeDetails['harbors'] | undefined
}

function labelTagColor(label: NodeLabel) {
  return { backgroundColor: LABEL_COLORS[label], color: '#fff' }
}

export function InspectorHeader({ node, harbors }: InspectorHeaderProps) {
  if (node === undefined) {
    return 'Node inspector'
  }

  const name = node.properties.name
  const displayName = typeof name === 'string' && name !== '' ? name : node.id
  const isGene = node.label === 'ResistanceGene'
  const isPriorityPathogen = node.label === 'Pathogen' && node.properties.isPriority === true

  return (
    <div className="inspector-header">
      <div className="inspector-badges">
        <ReadOnlyTag size="small" style={labelTagColor(node.label)}>
          {node.label}
        </ReadOnlyTag>
        {isPriorityPathogen && (
          <ReadOnlyTag size="small" color="3">
            Priority pathogen
          </ReadOnlyTag>
        )}
        {isGene && harbors !== undefined && harbors.plasmidBorne > 0 && (
          <ReadOnlyTag size="small" color="4">
            Mobile resistance (plasmid-borne)
          </ReadOnlyTag>
        )}
      </div>
      <Typography as="h2" variant="title-3" className="inspector-title">
        {displayName}
      </Typography>
    </div>
  )
}
