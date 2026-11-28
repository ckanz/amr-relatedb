[PRD]
# PRD: Canvas WebGL at Zoom > 1 and Dual-Panel by Rel Type; Atlas Hierarchical Layout

## Overview

Two focused UI/UX improvements to the graph explorer frontend:

1. **Canvas tab — WebGL renderer activation**: Switch to the WebGL renderer when the user zooms beyond 1×, so dense graphs get GPU-accelerated rendering.
2. **Canvas tab — Dual-panel by relationship type**: When both HARBORS and non-HARBORS relationships are present, split the canvas into two NVL instances (left/right). Each side shows all nodes plus only its own relationship type. Hover state is synchronized across both panels.
3. **Atlas tab — Hierarchical layout**: Render Atlas card previews with the hierarchical layout (direction: right, packing: bin) instead of circular. Also set `disableWebWorkers: true` in NVL options to avoid spawning many web workers for small preview graphs.

## Goals

- WebGL renderer activates automatically above zoom 1× so users don't have to toggle it.
- Relationship-type panels give a clearer view of the HARBORS vs. non-HARBORS subgraphs without losing nodes.
- Hover cross-panel keeps selection context consistent.
- Atlas cards use a more informative hierarchical layout for the preview thumbnail.
- Atlas cards consume fewer workers when generating many card previews.

## Quality Gates

These commands must pass for every user story:
- `yarn workspace @neo4j-nvl/base build` — Library build must succeed
- `yarn workspace @neo4j-nvl/base eslint` — Library lint must pass
- `yarn workspace @neo4j-nvl/base test` — Library tests must pass

For UI stories, also include:
- `yarn workspace @neo4j-nvl/base build` — Library build must succeed

## User Stories

### US-001: Canvas switches to WebGL when zoom > 1

**Description:** As a user, I want the canvas to automatically switch to the WebGL renderer when zooming beyond 1× so dense graphs render smoothly without manual toggling.

**Acceptance Criteria:**
- [ ] When zoom ≤ 1×, NVL options use `renderer: 'canvas'`
- [ ] When zoom > 1×, NVL options use `renderer: 'webgl'`
- [ ] The renderer switch must not reset node positions (retainPositions = true)
- [ ] The existing `onWebGLContextLost` handler in GraphCanvas is preserved
- [ ] The existing `restart` call on WebGL context lost is preserved

### US-002: Canvas splits into dual panels by relationship type

**Description:** As a user, I want two side-by-side NVL instances when both HARBORS and non-HARBORS relationships are present, so I can inspect each relationship type independently while keeping nodes in context.

**Acceptance Criteria:**
- [ ] When only one relationship type is present, render a single NVL instance as before
- [ ] When both HARBORS and non-HARBORS relationships exist, render two NVL instances (left and right)
- [ ] Each NVL instance receives all nodes from the current graph state
- [ ] Each NVL instance receives only its own relationship type (HARBORS-only or non-HARBORS-only)
- [ ] Nodes share the same layout positions across both panels (positions are computed once and applied to both NVL instances)
- [ ] Hovering a node in either panel highlights it in the other panel (hover state is shared)
- [ ] Clicking a node in either panel sets the same `selectedNodeId` in `graphState`
- [ ] Canvas click in either panel clears the selected node
- [ ] Node double-click (expand) in either panel expands that node via `expansion.expand`
- [ ] The layout mode, display options, and filter state remain unchanged for the dual-panel mode
- [ ] The GraphControls, GraphLegend, and GraphNotices components continue to render as before

### US-003: Atlas cards use hierarchical layout with web workers disabled

**Description:** As a user, I want Atlas card previews to use the hierarchical layout so the preview shows a structured view, and I want to avoid spawning many web workers for small preview graphs.

**Acceptance Criteria:**
- [ ] Atlas card previews must use the hierarchical layout (`direction: 'right'`, `packing: 'bin'`) instead of the circular layout.
- [ ] NVL options for the Atlas tab must include `disableWebWorkers: true` to limit worker creation.
- [ ] Existing Atlas card rendering logic remains intact, only layout and worker options change.

[/PRD]