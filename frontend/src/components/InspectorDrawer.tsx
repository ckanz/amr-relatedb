import { Drawer } from '@neo4j-ndl/react'
import type { QueryFilters } from '../types/amr'

interface InspectorDrawerProps {
  filters: QueryFilters
}

export function InspectorDrawer({ filters }: InspectorDrawerProps) {
  return (
    <Drawer isExpanded={false} type="push" position="right" aria-label="Node inspector">
      <Drawer.Header>Node inspector</Drawer.Header>
      <Drawer.Body>
        <p>
          Filters: {filters.priorityOnly ? 'priority pathogens' : 'all pathogens'}, min prevalence{' '}
          {filters.minPrevalence}%, strict variants{' '}
          {filters.includeStrictVariants ? 'included' : 'excluded'}.
        </p>
      </Drawer.Body>
    </Drawer>
  )
}

export default InspectorDrawer
