import { FilledButton, Flex, OutlinedButton, StatusLabel } from '@neo4j-ndl/react'
import { BeakerOutlineIcon, ShareOutlineIcon, Squares2X2OutlineIcon } from '@neo4j-ndl/react/icons'
import { PRESET_QUERIES, type ActiveQuery, type PresetId } from '../../queryPresets'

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

export interface PresetListProps {
  activeQuery: ActiveQuery | null
  disabled: boolean
  onQueryChange: (query: ActiveQuery) => void
}

/** Curated preset buttons plus a badge for an active custom search. */
export function PresetList({ activeQuery, disabled, onQueryChange }: PresetListProps) {
  return (
    <>
      <Flex gap="8" className="preset-list">
        {PRESET_QUERIES.map((preset) => {
          const isSelected = activeQuery?.type === 'preset' && activeQuery.presetId === preset.id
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
      {activeQuery?.type === 'search' && (
        <StatusLabel variant="discovery" fill="semi-filled" size="small">
          Custom search · {activeQuery.term}
        </StatusLabel>
      )}
    </>
  )
}

export default PresetList
