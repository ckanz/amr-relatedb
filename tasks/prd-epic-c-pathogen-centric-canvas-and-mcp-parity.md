# PRD: Epic C — Pathogen-Centric Canvas UX, Pinned Anchors, Force Clustering & MCP Parity

## Overview

Redesign the **Canvas** experience and **MCP App Widget** around a **pathogen-first mental model** designed for non-scientists, eliminating force-directed "hairballs" while keeping 100% 1:1 fidelity with the underlying Relate openCypher graph (zero virtual relationships or synthetic summary nodes).

The Atlas tab remains untouched. On the Canvas tab and inside the MCP widget, users anchor exploration on **1 to 6 recognizable pathogens**, arranged via deterministic pinned coordinates while NVL's force-directed layout naturally pulls shared resistance genes and antibiotics between them. Plain-English layer toggles (**Antibiotics**, **How it resists**, **Spreadable / plasmid-only**, **Gene family clusters**, and **Pin pathogens**) let users peel back complexity interactively on both surfaces.

## Goals

- Replace the multi-hub hairball landing experience with a **Pathogen Picker & Multi-Pathogen Comparison** flow (1 pathogen = focused radial hub; 2–6 pathogens = side-by-side shared-resistance comparison).
- Establish clear visual hierarchy in `nvlStyling.ts` (large `Pathogen` and `DrugClass` anchors, compact `ResistanceGene` bridges) without affecting `AtlasCard` compact thumbnails.
- Pin `:Pathogen` nodes geometrically (`1` = center `(0, 0)`, `2` = horizontal magnetic poles `(-R, 0)` / `(+R, 0)`, `3–6` = even circle, `>6` = auto-unpinned) when `forceDirected` layout is active.
- Enable NVL `forceDirected` clustering (`clustering` / `clusterBy` in `@neo4j-nvl/base`) to group `:ResistanceGene` nodes by `geneFamily` while leaving `:Pathogen`, `:DrugClass`, and `:Mechanism` unclustered.
- Add an interactive, plain-English **Layer Toggle Bar** inside `<GraphWorkspace />` (`Antibiotics`, `How it resists`, `Spreadable only`, `Group gene families`, `Pin pathogens`) that filters visible real graph elements client-side without losing expansions or requiring re-queries.
- Bring full parity to the **MCP Server & Widget**: add a `compare_pathogens` UI tool, align `visualize_resistance_pathway` and `McpWidget` defaults with the anti-hairball layer/layout model, and pass initial `displayOptions` + `layout` hints via `structuredContent`.

## Non-Goals

- Modifying the **Atlas** tab (`AtlasView`, `AtlasCard`, `atlasQueries.ts`, or `compact: true` thumbnail styling).
- Introducing virtual edges (`:RESISTS`) or synthetic super-nodes (`:GeneFamilyCluster`) not stored in Relate.
- Adding Playwright, Cypress, or network-dependent tests.

## Critical Codebase Constraints

1. **JSDoc Gate (`frontend/src/publicDocumentation.test.ts`):** Every exported function, constant, class, or type in `frontend/src/db/`, `frontend/src/hooks/`, and `frontend/src/graph/` **must** have JSDoc (or `// doc:allow-trivial -- <reason>` for pure re-exports).
2. **MCP Single-File Bundle Gate (`frontend/scripts/check-mcp-bundle.mjs`):** `useGraphLayout.ts` **must keep `disableWebWorkers: true`** on `nvlOptions`. Removing it causes Vite/NVL to emit external layout worker references (`HierarchicalLayout.worker`) that fail `npm run build:mcp`.
3. **Verify Installed NVL 2.1.0 Typings Before Coding:** Inspect `frontend/node_modules/@neo4j-nvl/base` TypeScript `.d.ts` files (and `skills/neo4j-nvl-skill/SKILL.md` if present) to confirm the exact `Node` (`x`, `y`, `pinned`) and `ForceDirectedOptions` (`clustering` / `clusterBy`) property signatures so `tsc -b` passes cleanly.
4. **Stable `nvlOptions` & `layoutOptions` Identities:** `@neo4j-nvl/react`'s `InteractiveNvlWrapper` re-triggers layout inside `useEffect` whenever `nvlOptions` or `layoutOptions` object references change. Memoize all option objects and callbacks strictly.

## Quality Gates

Every user story must pass:

- `python3 -m py_compile etl/*.py mcp/*.py`
- `python3 -m pytest etl/ -q`
- `python3 -m pytest mcp/ -q`
- `cd frontend && npm run typecheck`
- `cd frontend && npm run lint`
- `cd frontend && npm test`

The final story must additionally pass:

- `cd frontend && npm run build`
- `cd frontend && npm run build:mcp`
- `cd frontend && npm run budgets`
- `cd frontend && npm run smoke:preview`

## Suggested Story Dependency Graph (for Beads Parallelism)

- `US-001` (Types, Graph Visibility Projection, Pinning Geometry & Visual Hierarchy) → foundation for frontend stories.
- `US-002` (Pathogen Focus & Multi-Pathogen Comparison Relate Queries) → depends on `US-001`.
- `US-003` (Force-Directed Clustering, Pinned Anchors & Canvas Layer Bar in `<GraphWorkspace />`) → depends on `US-001` (can run in parallel with `US-002` and `US-005`).
- `US-004` (Pathogen-Centric Sidebar & Cold-Start Landing Flow) → depends on `US-002` and `US-003`.
- `US-005` (MCP Server `compare_pathogens` Tool & Anti-Hairball Defaults in `mcp/`) → independent Python track; can run in parallel with `US-001`–`US-004`.
- `US-006` (MCP Widget Parity, Cross-Surface Polish & Full Gate Verification) → depends on `US-003`, `US-004`, and `US-005`.

---

## User Stories

### US-001: Display Layer Projection, Pinned Pathogen Geometry & Role-Based Node Sizing

**Description:** As a non-scientist reading the graph, I want pathogens and drug classes to stand out visually over compact resistance-gene bridges, want 1–6 pathogens anchored in predictable spatial zones, and want layer toggles to cleanly show/hide real relationship layers.

**Acceptance Criteria:**
- [ ] Extend `GraphDisplayOptions` and `DEFAULT_GRAPH_DISPLAY_OPTIONS` in `frontend/src/types/amr.ts`:
  - `showDrugClasses: boolean` (default `true` — controls `:CONFERS_RESISTANCE_TO` edges and `:DrugClass` nodes)
  - `showMechanisms: boolean` (default `false` — controls `:USES_MECHANISM` edges and `:Mechanism` nodes)
  - `plasmidOnly: boolean` (default `false` — restricts `:HARBORS` edges to `isPlasmidBorne(rel, filters) === true`)
  - `groupByGeneFamily: boolean` (default `false`)
  - `pinPathogens: boolean` (default `true`)
- [ ] Create `frontend/src/graph/layerProjection.ts` (with JSDoc) exporting `projectVisibleGraph(nodes, relationships, filters, displayOptions, protectedNodeIds?)`:
  - Filters out `:CONFERS_RESISTANCE_TO` edges when `showDrugClasses === false` and `:USES_MECHANISM` edges when `showMechanisms === false`.
  - When `plasmidOnly === true`, keeps only `:HARBORS` edges where `isPlasmidBorne(toHarborsPrevalence(rel), filters)` is `true`, and prunes `:ResistanceGene` nodes that had `:HARBORS` edges in the raw graph but zero surviving `:HARBORS` edges (along with their downstream edges), while always preserving `:Pathogen` nodes and any ID in `protectedNodeIds` (e.g., a directly searched gene or hub).
  - Prunes `:DrugClass` (when `showDrugClasses === false` or orphaned by `plasmidOnly`) and `:Mechanism` (when `showMechanisms === false` or orphaned by `plasmidOnly`) unless in `protectedNodeIds`.
  - Never mutates `graphState`—toggling a layer back ON immediately restores hidden nodes/edges from `graphState`.
- [ ] Create `frontend/src/graph/pathogenAnchors.ts` (with JSDoc) exporting `MAX_PINNED_PATHOGENS = 6` and `computePathogenPinMap(nodes: ReadonlyArray<GraphNode>, enabled: boolean)`:
  - Collects `:Pathogen` nodes sorted deterministically (`compareNames` then `compareIds`).
  - Returns an empty `Map` when `!enabled`, `pathogens.length === 0`, or `pathogens.length > MAX_PINNED_PATHOGENS` (also returning `isAutoUnpinned: pathogens.length > MAX_PINNED_PATHOGENS`).
  - `1` pathogen: `{ x: 0, y: 0 }`.
  - `2` pathogens: `{ x: -360, y: 0 }` and `{ x: 360, y: 0 }`.
  - `3..6` pathogens: evenly spaced on a circle starting at top (`-Math.PI / 2`) with radius `Math.max(380, Math.min(680, 260 + nodes.length * 3))`.
- [ ] Update `toNvlNode` in `frontend/src/graph/nvlStyling.ts` to accept optional `pinPosition?: { x: number; y: number }` (`...(pinPosition ? { x: pinPosition.x, y: pinPosition.y, pinned: true } : {})`) and apply role-based non-compact sizes:
  - `Pathogen`: `38` (`isPriority !== false`) / `28` (`isPriority === false`)
  - `DrugClass`: `30`
  - `Mechanism`: `24`
  - `ResistanceGene`: `16`
  - Keep `compact: true` sizes (`15` / `10`) completely unchanged so `AtlasCard` thumbnails do not change.
- [ ] Update `frontend/src/graph/__tests__/nvlStyling.test.ts` and add `layerProjection.test.ts` and `pathogenAnchors.test.ts` covering 1, 2, 3–6, and 7+ pathogen cases plus plasmid/mechanism/drug-class projection.

### US-002: Pathogen Focus & Multi-Pathogen Comparison Queries (`pathogenQueries.ts`)

**Description:** As a user exploring bacteria, I want dedicated Relate WASM queries to inspect a single pathogen's top resistance pathways or compare 2–6 pathogens side-by-side with their shared and unique resistance genes, antibiotics, and mechanisms.

**Acceptance Criteria:**
- [ ] Create `frontend/src/db/pathogenQueries.ts` (with JSDoc on all exports, reusing `cypherFragments.ts`):
  - `DEFAULT_GENES_PER_PATHOGEN = 20` (with support for scaling via `filters.maxNodes`).
  - `getDefaultLandingPathogen(filters: QueryFilters)`: selects `path_klebsiella_pneumoniae` if present under `filters`, otherwise falls back to the pathogen with the highest matching `HARBORS` count (or first pathogen alphabetically), so both the full CARD seed and `seed.fixture.json` resolve cleanly.
  - `getPathogenFocusSubgraph(pathogenIds: string[], filters: QueryFilters, perPathogenGeneLimit?)`:
    - Supports `1` to `6` pathogen IDs.
    - For each pathogen, fetches the `:Pathogen` node (even if 0 `HARBORS` match current filters) plus its top-ranked `(p)-[h:HARBORS]->(g:ResistanceGene)` edges ordered by active prevalence DESC, `g.name` ASC up to the per-pathogen budget (`Math.max(10, Math.floor(limit / pathogenIds.length))`, defaulting to `20` for 1 pathogen at the `100` tier).
    - Attaches `OPTIONAL MATCH (g)-[c:CONFERS_RESISTANCE_TO]->(d:DrugClass)` and `OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)` **after** limiting `g` per pathogen so `Mechanism` and `DrugClass` nodes are loaded into `graphState` ready for instant layer toggling without row-explosion truncation bugs.
    - Also includes any `:HARBORS` edge connecting another selected pathogen in `pathogenIds` to any returned gene `g` (satisfying `filters`) so shared resistance genes between compared pathogens always display **all** bridges among the selected pathogens even if a gene ranked `#1` in Pathogen A and `#25` in Pathogen B!
- [ ] Extend `ActiveQuery` in `frontend/src/queryPresets.ts` with:
  - `{ type: 'pathogens'; pathogenIds: string[]; pathogenNames: string[] }`
  - Wire `executeActiveQuery` and `getActiveViewTitle` (`"Pathogen: Klebsiella pneumoniae"` for 1; `"Compare: Klebsiella pneumoniae vs. Escherichia coli"` for 2; `"Compare: 4 Pathogens"` for 3+).
  - Keep existing `preset`, `search`, `hub`, `browseHub`, and `pathway` variants working so Atlas handoffs, Search, Pathway Finder, and legacy presets remain 100% functional.
- [ ] Update `getResistancePathway` in `frontend/src/db/browseQueries.ts` and `getSuperbugHubs` / `searchSubgraph` in `frontend/src/db/queries.ts` if needed so `OPTIONAL MATCH (g)-[u:USES_MECHANISM]->(m:Mechanism)` is attached after pathway limiting (making the `How it resists` toggle work consistently across all query types).
- [ ] Add `frontend/src/db/__tests__/pathogenQueries.test.ts` testing 1-pathogen focus, 2-pathogen shared-gene bridge guarantees, 0-match pathogen retention, and default landing pathogen resolution against `seed.fixture.json`.

### US-003: Force-Directed Clustering, Pinned Anchors & Layer Toggle Bar in `<GraphWorkspace />`

**Description:** As a user on either the Web Canvas or MCP Widget, I want NVL's force-directed layout to support gene-family clustering and pinned pathogen anchors, and I want plain-English layer pills right on the workspace to toggle Antibiotics, How it resists, Spreadable (plasmid-only), Gene families, and Pinning.

**Acceptance Criteria:**
- [ ] Inspect `frontend/node_modules/@neo4j-nvl/base` typings for `ForceDirectedOptions` / `ClusteringOptions`, and update `frontend/src/hooks/useGraphLayout.ts`:
  - Enable `groupByGeneFamily` clustering when `effectiveLayout === 'forceDirected'` **as well as** `'hierarchical'` (passing the exact typed `ForceDirectedOptions` clustering configuration for `'forceDirected'` and `{ direction: 'right', packing: 'bin', clusterBy }` for `'hierarchical'`).
  - Return `undefined` from `clusterBy` for `:Pathogen`, `:DrugClass`, `:Mechanism`, and blank `geneFamily` values so clinical anchors remain unclustered.
  - Preserve `disableWebWorkers: true` and strict `useMemo` reference stability when clustering is off (`EMPTY_LAYOUT_OPTIONS`).
- [ ] Wire `projectVisibleGraph` and `computePathogenPinMap` into `GraphCanvas.tsx`:
  - Project `visibleNodes` and `visibleRelationships` from `graphState` + `displayOptions` before mapping to NVL nodes/relationships.
  - Apply `computePathogenPinMap` **only** when `effectiveLayout === 'forceDirected'` and `displayOptions.pinPathogens === true`.
  - If `isAutoUnpinned` is `true` (`> 6` pathogens visible while `pinPathogens` is on), display a non-intrusive info notice in `GraphNotices` explaining that pathogen pinning pauses above 6 pathogens.
- [ ] Create `frontend/src/components/graph/GraphLayerBar.tsx` rendered inside `<GraphWorkspace />` / `GraphCanvas` (so **both** `App.tsx` and `McpWidget` get it automatically):
  - Plain-English toggle pills/chips (accessible `aria-pressed` buttons or Needle controls) with live counts where helpful:
    1. **Antibiotics** (`showDrugClasses`)
    2. **How it resists** (`showMechanisms`)
    3. **Spreadable only** (`plasmidOnly` — accented with the purple plasmid indicator)
    4. **Gene families** (`groupByGeneFamily` — disabled when `effectiveLayout === 'circular'`)
    5. **Pin bacteria** (`pinPathogens` — active/enabled in `forceDirected` when `1..6` pathogens are present)
- [ ] Update `WorkspaceHeading.tsx` so node/relationship count badges reflect visible vs. total counts when a layer hides elements (e.g., `24 visible · 38 loaded` or concise equivalent).
- [ ] Update `GraphCanvas.layout.test.tsx` and add `GraphLayerBar.test.tsx` verifying force-directed clustering options, 1/2/6/7 pathogen pinning behavior, and instant client-side layer toggling without triggering `executeActiveQuery`.

### US-004: Pathogen-Centric Sidebar & Cold-Start Landing Flow

**Description:** As a non-scientist opening the app, I want the sidebar and initial canvas centered on familiar bacteria—letting me pick one pathogen or compare up to 6 side-by-side—without losing access to Browse, Pathway, or curated presets.

**Acceptance Criteria:**
- [ ] Create `frontend/src/components/PathogenExplorerPanel.tsx`:
  - Loads pathogens via `listBrowseEntities('Pathogen', filters)` (or `getAtlasHubSummaries('Pathogen', filters)` so pathogens remain selectable even at strict thresholds), sorted with priority pathogens / highest gene counts first and a quick name filter input.
  - Single-clicking a pathogen focuses it immediately (`{ type: 'pathogens', pathogenIds: [id], pathogenNames: [name] }`).
  - Includes an explicit **"+ Compare"** toggle/checkbox per pathogen (up to `MAX_PINNED_PATHOGENS = 6`) with a selected-chips tray at the top showing the 1–6 active pathogens and a **"Clear to 1"** reset action.
  - Displays plain-English badges on each pathogen row (`Priority`, `N genes`, `M spreadable`).
- [ ] Update `ExplorerSidebar.tsx` (and `sidebar/` subcomponents from Epic B):
  - Make **`Pathogens`** the first and default tab in the `Explore` mode tabs (`Pathogens` | `Browse` | `Pathway`).
  - Move `PresetList` cleanly into a compact **"Quick views"** collapsible/section inside `Browse` (or keep a secondary trigger) so `Superbug Hubs`, `Carbapenem Resistance`, and `Efflux Pumps` remain reachable without cluttering the primary pathogen flow.
  - Remove the duplicated `Group genes by family` switch from `SidebarRefineSection` if it now lives on `GraphLayerBar` (or keep them synchronized via `displayOptions`—ensure helper copy accurately says it works in both Force-Directed and Hierarchical layouts!).
- [ ] Update `useQueryRunner.ts` / `App.tsx`:
  - On initial hydration ready, resolve `getDefaultLandingPathogen(DEFAULT_QUERY_FILTERS)` and run a single-pathogen focus query (`layoutMode: 'forceDirected'`, `showMechanisms: false`, `showDrugClasses: true`, `pinPathogens: true`) instead of booting into the 5-hub `superbug-hubs` hairball.
  - When `activeQuery.type === 'pathogens'` is selected and `!layoutPinned`, default `layoutMode` to `'forceDirected'` so pinned pathogen poles/rings take effect naturally.
- [ ] Update `ExplorerSidebar.test.tsx`, `queryPresets.test.ts`, `App.test.tsx`, and add `PathogenExplorerPanel.test.tsx` to cover single-pathogen focus, 2–6 pathogen comparison selection, 6-pathogen cap enforcement, and the cold-start landing flow.

### US-005: MCP Server `compare_pathogens` Tool & Pathogen-Centric Defaults (`mcp/`)

**Description:** As an AI agent host (Claude Desktop, VS Code, OpenCode) connected to the AMR MCP server, I want a first-class `compare_pathogens` visual tool and clean anti-hairball display defaults on `visualize_resistance_pathway` so graphs rendered in chat match the redesigned Web Canvas.

**Acceptance Criteria:**
- [ ] In `mcp/queries.py` (and `mcp/formatting.py`), add `compare_pathogens_graph(...)`:
  - Accepts `pathogens: Sequence[str]` (1 to 6 pathogen names or exact IDs; raises `ValueError` / `ToolError` if empty or `> 6`), `plasmid_only: bool = False`, `limit_per_pathogen: int = 20` (1..50), plus `priorityOnly`, `minPrevalence`, `includeStrictVariants`.
  - Resolves each selector case-insensitively to matching `:Pathogen` node(s) (preferring exact ID or exact case-insensitive name match, otherwise top match; raises actionable `ToolError` suggesting `search_amr_graph` if any selector matches nothing).
  - Executes the same multi-pathogen Cypher semantics as `US-002` (per-pathogen top `HARBORS` genes, guaranteed cross-pathogen `HARBORS` bridges among the selected pathogens, attached `CONFERS_RESISTANCE_TO` drug classes and `USES_MECHANISM` mechanisms).
  - Formats cited Markdown (`mcp/formatting.py`) with a **Shared Resistance Genes** table (when 2+ pathogens are compared, highlighting plasmid-borne jumpers and ARO links) followed by per-pathogen summaries.
- [ ] In `mcp/server.py`, register `@server.tool(meta={"ui": {"resourceUri": WIDGET_URI}}, structured_output=False)` for `compare_pathogens`:
  - Include `_FILTER_DOCUMENTATION` in its tool description.
  - Return `_graph_result(...)` enriched with top-level `"layout": "forceDirected"` and `"displayOptions": {"showDrugClasses": True, "showMechanisms": False, "plasmidOnly": plasmidOnly, "pinPathogens": True, "groupByGeneFamily": False}` inside `structuredContent`.
- [ ] Update `visualize_resistance_pathway` in `mcp/server.py` (without breaking existing `structured["filters"]` keys asserted in `mcp/tests/test_server.py`!):
  - Add top-level `"layout"` (`"hierarchical"` when both `pathogen` and `drugClass` are specified, otherwise `"forceDirected"`) and `"displayOptions": {"showDrugClasses": True, "showMechanisms": False, "plasmidOnly": plasmidOnly, "pinPathogens": True, "groupByGeneFamily": False}` to `structuredContent`.
- [ ] Update `mcp/tests/test_server.py` (`test_tool_list_metadata_and_widget_resource` tool set assertion) and `mcp/tests/test_queries.py` with thorough tests for `compare_pathogens` (1 pathogen, 2 pathogens sharing `KPC-2` / `OXA-48`, `plasmidOnly=True`, unknown pathogen error, and >6 pathogens error).

### US-006: MCP Widget Parity, Styling & End-to-End Gate Verification

**Description:** As a user interacting with an MCP graph inline in chat or in the standalone Web App, I want the widget to honor server layout/layer hints, let me toggle layers/pinning/clustering interactively, and pass all bundle, budget, and smoke gates.

**Acceptance Criteria:**
- [ ] Update `frontend/src/mcp/payloadValidation.ts` and `frontend/src/mcp-widget.tsx`:
  - Safely parse optional `layout: LayoutMode` and `displayOptions: Partial<GraphDisplayOptions>` from `structuredContent` (falling back to `'forceDirected'` and `DEFAULT_GRAPH_DISPLAY_OPTIONS` when omitted or malformed).
  - When a new tool result arrives in `McpWidget`, initialize `layout` and `displayOptions` from those validated hints while allowing the user to toggle any pill on `<GraphLayerBar />` or switch layouts interactively afterward.
  - Forward `plasmidOnly` if appropriate or keep `expand_node` merged cleanly into `graphState` without resetting user-toggled `displayOptions`.
- [ ] Add clean, theme-aware styles (`light` and `dark` Needle tokens) in `frontend/src/styles/` for `.graph-layer-bar`, `.pathogen-explorer-panel`, `.pathogen-compare-tray`, and responsive wrapping on narrow MCP iframe viewports.
- [ ] Update `README.md` MCP tool list to document `compare_pathogens` alongside `visualize_resistance_pathway`, `search_amr_graph`, `query_amr_cypher`, and `expand_node`.
- [ ] Update `frontend/src/mcp/__tests__/mcpWidget.test.tsx` and `payloadValidation.test.ts` to verify `layout` + `displayOptions` hydration and interactive `<GraphLayerBar />` toggles inside `<McpWidget />`.
- [ ] Run every Python and Frontend Quality Gate (`py_compile`, `pytest etl/`, `pytest mcp/`, `typecheck`, `lint`, `test`, `build`, `build:mcp`, `budgets`, `smoke:preview`) and record verification notes in `.ralph-tui/progress.md`.

---

## Manual Verification Checklist (Human)

1. Run `cd frontend && npm run dev` and confirm the app opens on a single priority pathogen (*Klebsiella pneumoniae* with real CARD data) pinned at the center, with readable **DrugClass** nodes and zero `:Mechanism` hairball crossings.
2. In the **Pathogens** sidebar tab, click **+ Compare** on *Escherichia coli* (and *Pseudomonas aeruginosa*); confirm the 2 pathogens pin to opposite sides (and 3 to a ring) while shared plasmid-borne genes settle visibly between them.
3. Click the **Spreadable only**, **How it resists**, **Gene families**, and **Pin bacteria** pills in the Canvas layer bar; verify each toggles instantaneously without losing selected nodes or double-click expansions, and verify `forceDirected` groups sibling gene families cleanly.
4. Switch to the **Atlas** tab and confirm cards, pagination, and thumbnails still behave identically.
5. Connect MCPJam, OpenCode, or Claude Desktop to `mcp/server.py` and ask: *"Compare carbapenem and plasmid resistance between Klebsiella pneumoniae and Escherichia coli."* Confirm `compare_pathogens` renders the pinned 2-pole comparison widget with working layer pills in both light and dark themes.
