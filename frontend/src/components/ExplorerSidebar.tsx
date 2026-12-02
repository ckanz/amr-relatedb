import { useCallback, useState } from 'react'
import { Box, Divider, Flex, StatusLabel, Tabs, Typography } from '@neo4j-ndl/react'
import { CommandLineOutlineIcon, Squares2X2OutlineIcon } from '@neo4j-ndl/react/icons'
import type { BrowseEntity } from '../db/browseQueries'
import type { ActiveQuery } from '../queryPresets'
import type { GraphDisplayOptions, QueryFilters } from '../types/amr'
import EntityBrowserPanel from './EntityBrowserPanel'
import PathogenExplorerPanel from './PathogenExplorerPanel'
import PathwayFinderPanel, {
  type PathwaySelection,
  type PathwaySummary,
} from './PathwayFinderPanel'
import PresetList from './sidebar/PresetList'
import SidebarRefineSection from './sidebar/SidebarRefineSection'

type SidebarMode = 'pathogens' | 'browse' | 'pathway'

export interface ExplorerSidebarProps {
  filters: QueryFilters
  disabled: boolean
  activeQuery: ActiveQuery | null
  displayOptions: GraphDisplayOptions
  pathwayFound: boolean | null
  pathwaySummary?: PathwaySummary | null
  onQueryChange: (query: ActiveQuery) => void
  onFiltersChange: (filters: QueryFilters) => void
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
}

export function ExplorerSidebar({
  filters,
  disabled,
  activeQuery,
  displayOptions,
  pathwayFound,
  pathwaySummary = null,
  onQueryChange,
  onFiltersChange,
  onDisplayOptionsChange,
}: ExplorerSidebarProps) {
  const [mode, setMode] = useState<SidebarMode>('pathogens')
  const handleSelectEntity = useCallback(
    (entity: BrowseEntity) => {
      onQueryChange({
        type: 'browseHub',
        nodeId: entity.id,
        label: entity.label,
        name: entity.name,
      })
    },
    [onQueryChange],
  )
  const handleTracePathway = useCallback(
    (selection: PathwaySelection) => {
      onQueryChange({ type: 'pathway', ...selection })
    },
    [onQueryChange],
  )

  return (
    <aside className="explorer-sidebar" aria-label="Graph exploration controls">
      <Flex className="sidebar-content" gap="24">
        <Flex gap="12">
          <Flex flexDirection="row" alignItems="center" gap="8" className="sidebar-section-heading">
            <Squares2X2OutlineIcon aria-hidden="true" />
            <Typography as="h2" variant="subheading-medium">
              Explore
            </Typography>
          </Flex>
          <Typography variant="body-small" className="sidebar-description">
            Pick a pathogen, or compare up to six, then follow the connections that matter.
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
            <Tabs.Tab id="browse" isDisabled={disabled}>
              Browse
            </Tabs.Tab>
            <Tabs.Tab id="pathway" isDisabled={disabled}>
              Pathway
            </Tabs.Tab>
          </Tabs>
          <Tabs.TabPanel value={mode} tabId="pathogens" className="sidebar-mode-panel">
            <PathogenExplorerPanel
              filters={filters}
              disabled={disabled}
              activeQuery={activeQuery}
              onQueryChange={onQueryChange}
            />
          </Tabs.TabPanel>
          <Tabs.TabPanel value={mode} tabId="browse" className="sidebar-mode-panel">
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
            <EntityBrowserPanel
              filters={filters}
              disabled={disabled}
              onSelectEntity={handleSelectEntity}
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
        <Divider />
        <SidebarRefineSection
          filters={filters}
          disabled={disabled}
          displayOptions={displayOptions}
          onFiltersChange={onFiltersChange}
          onDisplayOptionsChange={onDisplayOptionsChange}
        />
      </Flex>
      <Box className="sidebar-data-note" padding="12" borderRadius="lg">
        <Flex flexDirection="row" alignItems="center" gap="8">
          <CommandLineOutlineIcon aria-hidden="true" />
          <Typography variant="subheading-small">Browser-native graph</Typography>
        </Flex>
        <Typography variant="body-small" className="sidebar-description">
          CARD knowledge, queried locally with Cypher. No data leaves your device.
        </Typography>
        <StatusLabel variant="success" fill="clean" size="small" hasIcon>
          Private by design
        </StatusLabel>
      </Box>
    </aside>
  )
}

export default ExplorerSidebar
