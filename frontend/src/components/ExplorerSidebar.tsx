import { Flex, Typography } from '@neo4j-ndl/react'
import { Squares2X2OutlineIcon } from '@neo4j-ndl/react/icons'
import type { ActiveQuery } from '../queryPresets'
import type { GraphNode, QueryFilters } from '../types/amr'
import PathogenExplorerPanel from './PathogenExplorerPanel'
import PresetList from './sidebar/PresetList'

export interface ExplorerSidebarProps {
  filters: QueryFilters
  disabled: boolean
  isQuerying: boolean
  activeQuery: ActiveQuery | null
  /** Nodes currently visible in the scene; pathogen selection is derived from these. */
  graphNodes: ReadonlyMap<string, GraphNode>
  onQueryChange: (query: ActiveQuery) => void
}

/** Pathogen and quick-view controls for the single Canvas explorer view. */
export function ExplorerSidebar({
  filters,
  disabled,
  isQuerying,
  activeQuery,
  graphNodes,
  onQueryChange,
}: ExplorerSidebarProps) {
  return (
    <aside className="explorer-sidebar" aria-label="Graph exploration controls">
      <Flex className="sidebar-content" gap="24">
        <Flex gap="12" className="sidebar-mode-column">
          <Flex flexDirection="row" alignItems="center" gap="8" className="sidebar-section-heading">
            <Squares2X2OutlineIcon aria-hidden="true" />
            <Typography as="h2" variant="subheading-medium">
              Explore
            </Typography>
          </Flex>
          <Typography variant="body-small" className="sidebar-description">
            Pick a pathogen, compare any number, or start from a quick view.
          </Typography>
          <div className="sidebar-mode-panel">
            <details className="sidebar-quick-views">
              <summary>Quick views</summary>
              <div className="sidebar-quick-views-body">
                <PresetList
                  activeQuery={activeQuery}
                  disabled={disabled}
                  onQueryChange={onQueryChange}
                />
              </div>
            </details>
            <PathogenExplorerPanel
              filters={filters}
              disabled={disabled}
              isQuerying={isQuerying}
              activeQuery={activeQuery}
              graphNodes={graphNodes}
              onQueryChange={onQueryChange}
            />
          </div>
        </Flex>
      </Flex>
    </aside>
  )
}

export default ExplorerSidebar
