import { useState } from 'react'
import { Flex, Tabs } from '@neo4j-ndl/react'
import type { ActiveQuery } from '../queryPresets'
import type { GraphNode, QueryFilters } from '../types/amr'
import AntibioticExplorerPanel from './AntibioticExplorerPanel'
import PathogenExplorerPanel from './PathogenExplorerPanel'

export interface ExplorerSidebarProps {
  filters: QueryFilters
  disabled: boolean
  isQuerying: boolean
  activeQuery: ActiveQuery | null
  /** Nodes loaded in the scene (before layer toggles); the selection is derived from these. */
  graphNodes: ReadonlyMap<string, GraphNode>
  onQueryChange: (query: ActiveQuery) => void
}

type ExplorerEntityMode = 'pathogens' | 'antibiotics'

/** Pathogen/antibiotic focus and comparison controls for the map explorer. */
export function ExplorerSidebar({
  filters,
  disabled,
  isQuerying,
  activeQuery,
  graphNodes,
  onQueryChange,
}: ExplorerSidebarProps) {
  const [entityMode, setEntityMode] = useState<ExplorerEntityMode>('pathogens')

  return (
    <aside className="explorer-sidebar" aria-label="Graph exploration controls">
      <Flex className="sidebar-content" gap="24">
        <Flex gap="12" className="sidebar-mode-column">
          <Tabs<ExplorerEntityMode>
            value={entityMode}
            onChange={setEntityMode}
            size="small"
            onBackground="default"
            className="sidebar-entity-switch"
            htmlAttributes={{ 'aria-label': 'Explorer entity' }}
          >
            <Tabs.Tab id="pathogens" isDisabled={disabled}>
              Pathogens
            </Tabs.Tab>
            <Tabs.Tab id="antibiotics" isDisabled={disabled}>
              Antibiotics
            </Tabs.Tab>
          </Tabs>
          <div className="sidebar-mode-panel">
            {entityMode === 'pathogens' ? (
              <PathogenExplorerPanel
                filters={filters}
                disabled={disabled}
                isQuerying={isQuerying}
                activeQuery={activeQuery}
                graphNodes={graphNodes}
                onQueryChange={onQueryChange}
              />
            ) : (
              <AntibioticExplorerPanel
                filters={filters}
                disabled={disabled}
                isQuerying={isQuerying}
                activeQuery={activeQuery}
                graphNodes={graphNodes}
                onQueryChange={onQueryChange}
              />
            )}
          </div>
        </Flex>
      </Flex>
    </aside>
  )
}

export default ExplorerSidebar
