import { useCallback, useState } from 'react'
import { Flex, Tabs, Typography } from '@neo4j-ndl/react'
import { Squares2X2OutlineIcon } from '@neo4j-ndl/react/icons'
import type { ActiveQuery } from '../queryPresets'
import type { QueryFilters } from '../types/amr'
import PathogenExplorerPanel from './PathogenExplorerPanel'
import PathwayFinderPanel, {
  type PathwaySelection,
  type PathwaySummary,
} from './PathwayFinderPanel'
import PresetList from './sidebar/PresetList'

type SidebarMode = 'pathogens' | 'pathway'

export interface ExplorerSidebarProps {
  filters: QueryFilters
  disabled: boolean
  activeQuery: ActiveQuery | null
  pathwayFound: boolean | null
  pathwaySummary?: PathwaySummary | null
  onQueryChange: (query: ActiveQuery) => void
}

export function ExplorerSidebar({
  filters,
  disabled,
  activeQuery,
  pathwayFound,
  pathwaySummary = null,
  onQueryChange,
}: ExplorerSidebarProps) {
  const [mode, setMode] = useState<SidebarMode>('pathogens')
  const handleTracePathway = useCallback(
    (selection: PathwaySelection) => {
      onQueryChange({ type: 'pathway', ...selection })
    },
    [onQueryChange],
  )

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
          <Tabs<SidebarMode>
            value={mode}
            onChange={setMode}
            className="sidebar-mode-tabs"
            size="small"
            fill="filled"
            onBackground="default"
            htmlAttributes={{ 'aria-label': 'Explorer mode' }}
          >
            <Tabs.Tab id="pathogens" isDisabled={disabled}>
              Pathogens
            </Tabs.Tab>
            <Tabs.Tab id="pathway" isDisabled={disabled}>
              Pathway
            </Tabs.Tab>
          </Tabs>
          <Tabs.TabPanel value={mode} tabId="pathogens" className="sidebar-mode-panel">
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
              activeQuery={activeQuery}
              onQueryChange={onQueryChange}
            />
          </Tabs.TabPanel>
          <Tabs.TabPanel value={mode} tabId="pathway" className="sidebar-mode-panel">
            <PathwayFinderPanel
              filters={filters}
              disabled={disabled}
              activeQuery={activeQuery}
              pathwayFound={pathwayFound}
              pathwaySummary={pathwaySummary}
              onTracePathway={handleTracePathway}
            />
          </Tabs.TabPanel>
        </Flex>
      </Flex>
    </aside>
  )
}

export default ExplorerSidebar
