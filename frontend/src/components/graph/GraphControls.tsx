import { Divider, IconButton, SegmentedControl } from '@neo4j-ndl/react'
import {
  ArrowsPointingOutOutlineIcon,
  CircleIcon,
  ConnectedNodesOutlineIcon,
  HierarchyOutlineIcon,
  MagnifyingGlassMinusOutlineIcon,
  MagnifyingGlassPlusOutlineIcon,
  TrashOutlineIcon,
} from '@neo4j-ndl/react/icons'
import type { LayoutMode } from '../../types/amr'

interface GraphControlsProps {
  isReady: boolean
  nodeCount: number
  effectiveLayout: LayoutMode
  onLayoutChange: (layout: LayoutMode) => void
  onFit: () => void
  onZoom: (factor: number) => void
  onClear: () => void
}

export function GraphControls({
  isReady,
  nodeCount,
  effectiveLayout,
  onLayoutChange,
  onFit,
  onZoom,
  onClear,
}: GraphControlsProps) {
  const isDisabled = !isReady || nodeCount === 0

  return (
    <div className="graph-controls" role="group" aria-label="Graph controls">
      <SegmentedControl<LayoutMode>
        size="small"
        hasOnlyIcons
        className="layout-controls"
        selected={effectiveLayout}
        onChange={onLayoutChange}
        htmlAttributes={{ 'aria-label': 'Graph layout' }}
      >
        <SegmentedControl.Item
          value="forceDirected"
          description="Force-directed"
          isDisabled={isDisabled}
        >
          <ConnectedNodesOutlineIcon />
        </SegmentedControl.Item>
        <SegmentedControl.Item
          value="hierarchical"
          description="Hierarchical"
          isDisabled={isDisabled}
        >
          <HierarchyOutlineIcon />
        </SegmentedControl.Item>
        <SegmentedControl.Item value="circular" description="Circular" isDisabled={isDisabled}>
          <CircleIcon />
        </SegmentedControl.Item>
      </SegmentedControl>
      <Divider orientation="vertical" />
      <IconButton description="Fit graph to view" isDisabled={isDisabled} onClick={onFit}>
        <ArrowsPointingOutOutlineIcon />
      </IconButton>
      <Divider orientation="vertical" />
      <IconButton description="Zoom in" isDisabled={isDisabled} onClick={() => onZoom(1.2)}>
        <MagnifyingGlassPlusOutlineIcon />
      </IconButton>
      <IconButton
        description="Zoom out"
        isDisabled={isDisabled}
        onClick={() => onZoom(1 / 1.2)}
      >
        <MagnifyingGlassMinusOutlineIcon />
      </IconButton>
      <Divider orientation="vertical" />
      <IconButton description="Clear canvas" isDisabled={isDisabled} onClick={onClear}>
        <TrashOutlineIcon />
      </IconButton>
    </div>
  )
}
