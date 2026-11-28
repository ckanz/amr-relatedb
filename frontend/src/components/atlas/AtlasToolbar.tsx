import { Select, TextInput } from '@neo4j-ndl/react'
import { MagnifyingGlassOutlineIcon } from '@neo4j-ndl/react/icons'
import type { AtlasSortKey } from '../../db/atlasQueries'

interface SelectOption<Value> {
  value: Value
  label: string
}

const SORT_OPTIONS: SelectOption<AtlasSortKey>[] = [
  { value: 'geneCount', label: 'Most resistance genes' },
  { value: 'plasmidCount', label: 'Most plasmid-borne' },
  { value: 'name', label: 'Name (A–Z)' },
]
const PAGE_SIZE_OPTIONS: SelectOption<number>[] = [
  { value: 12, label: '12 per page' },
  { value: 24, label: '24 per page' },
]

interface AtlasToolbarProps {
  isReady: boolean
  searchInput: string
  sortBy: AtlasSortKey
  pageSize: number
  onSearchChange: (value: string) => void
  onSortChange: (sortBy: AtlasSortKey) => void
  onPageSizeChange: (pageSize: number) => void
  disableWebWorkers?: boolean
}

export function AtlasToolbar({
  isReady,
  searchInput,
  sortBy,
  pageSize,
  onSearchChange,
  onSortChange,
  onPageSizeChange,
}: AtlasToolbarProps) {
  const selectedSort = SORT_OPTIONS.find((option) => option.value === sortBy) ?? SORT_OPTIONS[0]
  const selectedPageSize =
    PAGE_SIZE_OPTIONS.find((option) => option.value === pageSize) ?? PAGE_SIZE_OPTIONS[0]

  return (
    <div className="atlas-toolbar">
      <TextInput
        label="Filter hub names"
        placeholder="Quick filter…"
        value={searchInput}
        onChange={(event) => onSearchChange(event.target.value)}
        isDisabled={!isReady}
        isClearable
        isFluid
        size="small"
        leadingElement={<MagnifyingGlassOutlineIcon />}
      />
      <Select<SelectOption<AtlasSortKey>>
        type="select"
        label="Sort by"
        size="small"
        isDisabled={!isReady}
        selectProps={{
          options: SORT_OPTIONS,
          value: selectedSort,
          isSearchable: false,
          onChange: (option) => {
            if (option !== null) {
              onSortChange(option.value)
            }
          },
        }}
      />
      <Select<SelectOption<number>>
        type="select"
        label="Per page"
        size="small"
        isDisabled={!isReady}
        selectProps={{
          options: PAGE_SIZE_OPTIONS,
          value: selectedPageSize,
          isSearchable: false,
          onChange: (option) => {
            if (option !== null) {
              onPageSizeChange(option.value)
            }
          },
        }}
      />
    </div>
  )
}
