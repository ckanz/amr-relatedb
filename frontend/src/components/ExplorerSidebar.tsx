import { useCallback, useState } from 'react'
import {
  Box,
  Divider,
  FilledButton,
  Flex,
  OutlinedButton,
  Select,
  StatusLabel,
  Switch,
  Tabs,
  Typography,
} from '@neo4j-ndl/react'
import {
  AdjustmentsHorizontalOutlineIcon,
  BeakerOutlineIcon,
  CommandLineOutlineIcon,
  ShareOutlineIcon,
  Squares2X2OutlineIcon,
} from '@neo4j-ndl/react/icons'
import type { BrowseEntity } from '../db/browseQueries'
import { PRESET_QUERIES, type ActiveQuery, type PresetId } from '../queryPresets'
import {
  MAX_NODES_OPTIONS,
  MIN_PREVALENCE_OPTIONS,
  type GraphDisplayOptions,
  type QueryFilters,
} from '../types/amr'
import EntityBrowserPanel from './EntityBrowserPanel'
import PathwayFinderPanel, {
  type PathwaySelection,
  type PathwaySummary,
} from './PathwayFinderPanel'

const PREVALENCE_OPTIONS = MIN_PREVALENCE_OPTIONS.map((value) => ({
  value,
  label: value === 0 ? 'All relationships' : `At least ${value}%`,
}))

const MAX_NODES_SELECT_OPTIONS = MAX_NODES_OPTIONS.map((value) => ({
  value,
  label: value === 'max' ? 'Max' : value.toLocaleString('en-US'),
}))

type PrevalenceOption = (typeof PREVALENCE_OPTIONS)[number]
type MaxNodesSelectOption = (typeof MAX_NODES_SELECT_OPTIONS)[number]
type SidebarMode = 'presets' | 'browse' | 'pathway'

const PRESET_DETAILS: Record<
  PresetId,
  { description: string; icon: typeof Squares2X2OutlineIcon }
> = {
  'superbug-hubs': {
    description: 'High-impact pathogens and their resistance networks',
    icon: Squares2X2OutlineIcon,
  },
  'carbapenem-resistance': {
    description: 'Trace genes and organisms linked to carbapenems',
    icon: BeakerOutlineIcon,
  },
  'efflux-pumps': {
    description: 'Explore efflux mechanisms across pathogens',
    icon: ShareOutlineIcon,
  },
}

export interface ExplorerSidebarProps {
  filters: QueryFilters
  disabled: boolean
  activeQuery: ActiveQuery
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
  const [mode, setMode] = useState<SidebarMode>('presets')
  const selectedPrevalence =
    PREVALENCE_OPTIONS.find((option) => option.value === filters.minPrevalence) ??
    PREVALENCE_OPTIONS[0]
  const selectedMaxNodes =
    MAX_NODES_SELECT_OPTIONS.find((option) => option.value === filters.maxNodes) ??
    MAX_NODES_SELECT_OPTIONS[0]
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
            Start with a curated view, then follow the connections that matter.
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
            <Tabs.Tab id="presets" isDisabled={disabled}>
              Presets
            </Tabs.Tab>
            <Tabs.Tab id="browse" isDisabled={disabled}>
              Browse
            </Tabs.Tab>
            <Tabs.Tab id="pathway" isDisabled={disabled}>
              Pathway
            </Tabs.Tab>
          </Tabs>
          <Tabs.TabPanel value={mode} tabId="presets" className="sidebar-mode-panel">
            <Flex gap="8" className="preset-list">
              {PRESET_QUERIES.map((preset) => {
                const isSelected =
                  activeQuery.type === 'preset' && activeQuery.presetId === preset.id
                const details = PRESET_DETAILS[preset.id]
                const PresetIcon = details.icon
                const content = (
                  <span className="preset-button-content">
                    <span>{preset.label}</span>
                    <span className="preset-description">{details.description}</span>
                  </span>
                )

                return isSelected ? (
                  <FilledButton
                    key={preset.id}
                    size="small"
                    isFluid
                    isDisabled={disabled}
                    leadingVisual={<PresetIcon />}
                    htmlAttributes={{ 'aria-pressed': true }}
                    onClick={() => onQueryChange({ type: 'preset', presetId: preset.id })}
                  >
                    {content}
                  </FilledButton>
                ) : (
                  <OutlinedButton
                    key={preset.id}
                    size="small"
                    variant="neutral"
                    isFluid
                    isDisabled={disabled}
                    leadingVisual={<PresetIcon />}
                    htmlAttributes={{ 'aria-pressed': false }}
                    onClick={() => onQueryChange({ type: 'preset', presetId: preset.id })}
                  >
                    {content}
                  </OutlinedButton>
                )
              })}
            </Flex>
            {activeQuery.type === 'search' && (
              <StatusLabel variant="discovery" fill="semi-filled" size="small">
                Custom search · {activeQuery.term}
              </StatusLabel>
            )}
          </Tabs.TabPanel>
          <Tabs.TabPanel value={mode} tabId="browse" className="sidebar-mode-panel">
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
        <Flex gap="16">
          <Flex flexDirection="row" alignItems="center" gap="8" className="sidebar-section-heading">
            <AdjustmentsHorizontalOutlineIcon aria-hidden="true" />
            <Typography as="h2" variant="subheading-medium">
              Refine
            </Typography>
          </Flex>
          <Flex gap="4">
            <Switch
              label="Priority pathogens only"
              isChecked={filters.priorityOnly}
              isDisabled={disabled}
              isFluid
              hasLeadingLabel
              onChange={(event) =>
                onFiltersChange({ ...filters, priorityOnly: event.target.checked })
              }
            />
            <Typography variant="body-small" className="filter-help-text">
              Focus on pathogens with the greatest clinical impact.
            </Typography>
          </Flex>
          <Select<PrevalenceOption>
            type="select"
            label="Minimum prevalence"
            helpText="Filter HARBORS relationships by prevalence."
            size="small"
            isDisabled={disabled}
            isFluid
            selectProps={{
              options: PREVALENCE_OPTIONS,
              value: selectedPrevalence,
              isSearchable: false,
              onChange: (option) => {
                if (option !== null) {
                  onFiltersChange({ ...filters, minPrevalence: option.value })
                }
              },
            }}
          />
          <Select<MaxNodesSelectOption>
            type="select"
            label="Maximum nodes"
            helpText="Approximate graph size; each pathway adds up to three nodes. Max returns every match and may be slow."
            size="small"
            isDisabled={disabled}
            isFluid
            selectProps={{
              options: MAX_NODES_SELECT_OPTIONS,
              value: selectedMaxNodes,
              isSearchable: false,
              onChange: (option) => {
                if (option !== null) {
                  onFiltersChange({ ...filters, maxNodes: option.value })
                }
              },
            }}
          />
          <Flex gap="4">
            <Switch
              label="Include strict variants"
              isChecked={filters.includeStrictVariants}
              isDisabled={disabled}
              isFluid
              hasLeadingLabel
              onChange={(event) =>
                onFiltersChange({ ...filters, includeStrictVariants: event.target.checked })
              }
            />
            <Typography variant="body-small" className="filter-help-text">
              Include close matches in addition to perfect hits.
            </Typography>
          </Flex>
          <Flex gap="4">
            <Switch
              label="Group genes by family"
              isChecked={displayOptions.groupByGeneFamily}
              isDisabled={disabled}
              isFluid
              hasLeadingLabel
              onChange={(event) =>
                onDisplayOptionsChange({ groupByGeneFamily: event.target.checked })
              }
            />
            <Typography variant="body-small" className="filter-help-text">
              Related resistance genes cluster together in the hierarchical layout.
            </Typography>
          </Flex>
        </Flex>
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
