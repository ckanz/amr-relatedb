import { Flex, Select, Switch, Typography } from '@neo4j-ndl/react'
import { AdjustmentsHorizontalOutlineIcon } from '@neo4j-ndl/react/icons'
import {
  MAX_NODES_OPTIONS,
  MIN_PREVALENCE_OPTIONS,
  type GraphDisplayOptions,
  type QueryFilters,
} from '../../types/amr'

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

export interface SidebarRefineSectionProps {
  filters: QueryFilters
  disabled: boolean
  displayOptions: GraphDisplayOptions
  onFiltersChange: (filters: QueryFilters) => void
  onDisplayOptionsChange: (options: GraphDisplayOptions) => void
}

/** Query filter and display controls shown under the sidebar's "Refine" heading. */
export function SidebarRefineSection({
  filters,
  disabled,
  displayOptions,
  onFiltersChange,
  onDisplayOptionsChange,
}: SidebarRefineSectionProps) {
  const selectedPrevalence =
    PREVALENCE_OPTIONS.find((option) => option.value === filters.minPrevalence) ??
    PREVALENCE_OPTIONS[0]
  const selectedMaxNodes =
    MAX_NODES_SELECT_OPTIONS.find((option) => option.value === filters.maxNodes) ??
    MAX_NODES_SELECT_OPTIONS[0]

  return (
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
          onChange={(event) => onFiltersChange({ ...filters, priorityOnly: event.target.checked })}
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
            onFiltersChange({
              ...filters,
              includeStrictVariants: event.target.checked,
            })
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
            onDisplayOptionsChange({
              ...displayOptions,
              groupByGeneFamily: event.target.checked,
            })
          }
        />
        <Typography variant="body-small" className="filter-help-text">
          Related resistance genes cluster together in the Force-Directed and Hierarchical layouts.
        </Typography>
      </Flex>
    </Flex>
  )
}

export default SidebarRefineSection
