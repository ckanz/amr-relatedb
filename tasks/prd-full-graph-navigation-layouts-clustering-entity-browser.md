# PRD: Full-Graph Navigation — Layouts, Clustering & Entity Browser

## Overview

The AMR Graph Explorer already provides three curated presets, free-text search, and an Atlas of small-multiple hub previews. The canvas still has no layout control, and users cannot intentionally browse the full entity directory or trace a selected Pathogen → Drug Class pathway. This epic augments those existing exploration paths rather than replacing them.

Repo-verified state (this is the real bottleneck, not a "100-node ceiling"):

| Limit | Current value | Where |
|---|---|---|
| `searchSubgraph` rows | `40` | `frontend/src/db/queries.ts` |
| `expandNodeNeighborhood` rows | `50` | `frontend/src/db/queries.ts`, `EXPANSION_LIMIT` |
| `getSuperbugHubs` rows | `80`, divided across up to 5 returned hubs | `frontend/src/db/queries.ts` |
| Atlas card neighborhood | fixed `30` relationships | `frontend/src/components/AtlasCard.tsx` |
| Atlas card-to-Canvas handoff | fixed `100` relationships | `frontend/src/queryPresets.ts` |
| WebGL switch | `nodes.size > 1000` | `CANVAS_NODE_LIMIT` in `GraphCanvas.tsx` |
| Layouts | `'forceDirected'` hardcoded | `GraphCanvas.tsx` |

Dataset (`frontend/public/data/amr_seed.json`): 413 pathogens (9 priority), 6,458 resistance genes, 53 drug classes, 8 mechanisms, 13,246 `HARBORS` edges, 6,521 `USES_MECHANISM` edges, **552 distinct gene families** (largest: PDC beta-lactamase, 639 genes).

This epic adds:

1. **Selectable NVL layouts** — `forceDirected`, `hierarchical` (`direction: 'right'`), `circular` — with a 250-node dagre guardrail and optional gene-family clustering in the hierarchical layout.
2. **Configurable query budgets** — a `maxNodes` tier (`100 | 250 | 500 | 1000`) threaded through search, expansion, superbug hubs, Browse hub neighborhoods, and pathway queries through one `queryLimits` table, where the `100` tier preserves today's defaults.
3. **Full entity browsing** — a `Presets | Browse | Pathway` mode switcher in `ExplorerSidebar`, a filterable directory of every Pathogen / Drug Class / Mechanism, and a Pathogen → Drug Class pathway finder.

Everything stays browser-local against `@relate/relate-wasm`. No backend, no ETL, no seed changes. Existing Atlas directory/card behavior, fixed 30-neighbor thumbnails, and fixed 100-relationship card-to-Canvas handoff remain unchanged.

### Three deliberate deviations from the original sketch

- **`groupByGeneFamily` is display state, not a `QueryFilters` field.** `App.tsx` re-runs `executeActiveQuery` whenever `filters` changes and *replaces* the graph, which would silently discard every node the user expanded. The flag therefore lives in a new `GraphDisplayOptions` object owned by `App`, so toggling clustering never touches Cypher. `maxNodes` remains in `QueryFilters` because it genuinely changes query budgets.
- **No synthetic `:GeneFamilyCluster` nodes.** `toGraphData` drops any node whose label is not in `NodeLabel`, and the double-click on a node is already bound to `expand(node.id)`. Clustering is NVL-only (`HierarchicalOptions.clusterBy`), matching the agreed scope.
- **Atlas and Browse use distinct hub query variants.** The existing Atlas `hub` variant keeps its fixed 100-relationship handoff. The new `browseHub` variant uses the configurable expansion budget and optional Circular layout, preventing the new navigation behavior from silently changing Atlas.

## Goals

- Let users switch between three purposeful layouts without losing selection or re-running queries.
- Expose the full directory of 413 pathogens, 53 drug classes, and 8 mechanisms, ranked by matching gene count under the active filters.
- Answer "how does Pathogen X resist Drug Class Y?" across the whole database in one interaction.
- Scale the canvas past today's 40/50/80 row budgets in predictable, testable steps up to 1,000.
- Preserve the current default landing view exactly: `superbug-hubs`, `maxNodes: 100`, `forceDirected`, same graph, same tests.
- Keep all new code offline-testable with the existing `seed.fixture.json`.

## Quality Gates

Run from the `frontend/` directory. These commands must pass for every user story:

- `npm run typecheck` — TypeScript project build check
- `npm run lint` — ESLint
- `npm test` — Vitest (`vitest run --passWithNoTests`)

Additional gates for the final story (US-008) only:

- `npm run build` — `tsc -b && vite build`
- `npm run smoke:preview` — static preview smoke test

UI verification note: no browser-automation skill is installed in this repo. UI behaviour is covered by jsdom component tests plus the manual verification checklist in US-008. Do not add Playwright, Cypress, or network-dependent tests. The Atlas epic already installed the component-testing dependencies, so this epic requires no npm install or network access.

## Verified Technical Baseline

- `GraphData` is `{ nodes: GraphNode[]; rels: GraphRel[] }` — the field is `rels`, not `relationships`.
- `QueryFilters` currently has exactly `priorityOnly`, `minPrevalence`, `includeStrictVariants`. Most tests build filters with `{ ...DEFAULT_QUERY_FILTERS, ...overrides }`, but `AtlasView.tsx` and `AtlasCard.tsx` manually construct memoized filter objects and must be updated when `maxNodes` becomes required.
- `ActiveQuery` lives in `frontend/src/queryPresets.ts`, not `types/amr.ts`: existing `search`, `preset`, and Atlas `hub` (`hubId`, `hubName`, `dimension`) variants, default `superbug-hubs`. `executeActiveQuery(query, filters)` is the single dispatch point; the Atlas `hub` route currently calls `getFullHubSubgraph(..., 100)`.
- `GraphCanvas` takes `{ filters, isReady, graphState, expansion }` and owns no layout state.
- `@neo4j-nvl/react` `InteractiveNvlWrapper` applies `nvlOptions.layout` and `nvlOptions.layoutOptions` through `useEffect` (`setLayout`, `setLayoutOptions`). Both must have stable identities or the layout re-runs every render.
- `setLayoutOptions(e = {})` replaces options on the active layout; switching layouts also re-initialises options. Pass `{}` (a shared frozen constant), never `undefined`, when leaving hierarchical.
- `HierarchicalOptions = { direction?: 'up'|'down'|'left'|'right'; packing?: 'bin'|'stack'; clusterBy?: ClusterByFn }`; `ClusterByFn = (nodeId: string) => string | number | undefined`. `clusterBy` is experimental and gets **only** a node id, so a `Map<nodeId, family>` must be built from the current graph.
- `circular` is available as `NvlOptions.layout: 'circular'` and accepts optional `sortFunction`.
- `toGraphData` keeps only labels present in `LABEL_COLORS` and dedupes rels by `from|type|to` — safe for joined pathway rows.
- Vitest runs with global `environment: 'node'`. The Atlas epic already added React 19-compatible jsdom and `@testing-library/*` dependencies, per-file jsdom opt-ins, and `frontend/src/test/setupDom.ts` with `matchMedia`, `ResizeObserver`, `IntersectionObserver`, `window.scrollTo`, and `Element.prototype.scrollTo` stubs; `HTMLElement.prototype.scrollIntoView` is the remaining stub to add.
- `@neo4j-ndl/react` 5.5.5 exports `Tabs` (+ `Tabs.Tab`, `Tabs.TabPanel`, `Tabs.Badge`), `SegmentedControl` (+ `.Item`, `hasOnlyIcons`, `description` tooltips), `Select`, `TextInput`, `Switch`, `Banner`, `Skeleton`.
- The synthetic fixture is tiny: 3 pathogens, 4 genes, 3 drug classes, 2 mechanisms, 4 `HARBORS` edges. It can prove semantics, not scale; scale is proven by asserting the resolved `$limit` parameters.

## Story Dependencies

`US-001 → US-002`; `US-003` is independent; `US-004` follows `US-001`/`US-003` (its layout tests need the completed jsdom setup); `US-005` follows `US-001`/`US-004`; `US-006` follows `US-002`/`US-003`/`US-004`/`US-005`; `US-007` follows `US-002`/`US-003`/`US-006`; `US-008` is last and depends on all preceding stories.

## User Stories

### US-001: Node-limit tiers and query-budget plumbing

As a developer, I want a single node-limit table wired into every query so that the UI's "Maximum nodes" control changes real query budgets without altering today's defaults.

**Acceptance Criteria:**
- [ ] `frontend/src/types/amr.ts` exports `LayoutMode = 'forceDirected' | 'hierarchical' | 'circular'`, `MaxNodesOption = 100 | 250 | 500 | 1000`, `MAX_NODES_OPTIONS = [100, 250, 500, 1000] as const`, and `DEFAULT_MAX_NODES = 100`.
- [ ] `QueryFilters` gains `maxNodes: MaxNodesOption`; `DEFAULT_QUERY_FILTERS.maxNodes` is `100`.
- [ ] `frontend/src/types/amr.ts` also exports `GraphDisplayOptions = { groupByGeneFamily: boolean }` and `DEFAULT_GRAPH_DISPLAY_OPTIONS = { groupByGeneFamily: false }`; `QueryFilters` does **not** gain a `groupByGeneFamily` field.
- [ ] New `frontend/src/db/queryLimits.ts` exports `QueryLimits` and `queryLimits(maxNodes: MaxNodesOption): QueryLimits` returning exactly:

  | `maxNodes` | `search` | `expansion` | `hubs` | `pathway` |
  |---|---|---|---|---|
  | 100 | 40 | 50 | 80 | 50 |
  | 250 | 100 | 125 | 200 | 125 |
  | 500 | 200 | 250 | 400 | 250 |
  | 1000 | 400 | 500 | 800 | 500 |

- [ ] `queryLimits` is a pure lookup with no I/O, imports nothing from `queries.ts` or `browseQueries.ts` (no cycles), and throws `RangeError` for a value outside the union.
- [ ] `searchSubgraph`, `expandNodeNeighborhood`, and `getSuperbugHubs` in `frontend/src/db/queries.ts` change their `limit` parameter to default from `queryLimits(filters.maxNodes)` (`search`, `expansion`, `hubs` respectively). An explicitly passed `limit` still wins.
- [ ] With `filters.maxNodes === 100`, all three functions produce the same rows, `truncated` flags, and Cypher `$limit` values as before this story.
- [ ] `getSuperbugHubs` keeps splitting its budget across the ranked hubs using the current `Math.max(1, Math.floor(limit / pathogenIds.length))` calculation (after the empty-ranking early return), and still ORs `truncated` across hubs; it does not divide by a hard-coded 5 when fewer hubs are returned.
- [ ] `frontend/src/hooks/useNodeExpansion.ts` uses `queryLimits(filters.maxNodes).expansion` for the query and for `truncationMessage`, so the notice names the limit that was actually applied. `EXPANSION_LIMIT = 50` stays exported and remains correct for the `100` tier.
- [ ] `groupByGeneFamily` is never read by any Cypher function; `queryFilters()` continues to send only `priorityOnly`, `minPrevalence`, `includeStrictVariants`.
- [ ] Manually constructed `QueryFilters` objects in `AtlasView.tsx`, `AtlasCard.tsx`, and any other call sites are updated to carry `maxNodes` so the new required field does not break typechecking or leave stale filter values.
- [ ] Atlas directory/count aggregates remain independent of `maxNodes`; Atlas cards keep their explicit 30-neighbor limit and the existing Atlas `hub` query keeps its explicit 100-relationship handoff. Atlas query keys may include `maxNodes` for a consistent refresh, but these fixed limits and results do not change.
- [ ] New `frontend/src/db/__tests__/queryLimits.test.ts` asserts all four rows and the `RangeError` case.
- [ ] New `frontend/src/db/__tests__/queries.limits.test.ts` mocks `../relateClient` and asserts the exact `$limit` passed for `maxNodes` 100 and 250 for all three functions, and that an explicit `limit` argument overrides the table.
- [ ] Existing `queries.test.ts`, `filters.test.ts`, `queryPresets.test.ts`, `transform.test.ts`, and `inspectorHelpers.test.ts` pass unchanged.
- [ ] Existing Atlas query/card/view tests pass with their fixed 30/100 limits intact; expectations are updated only where the new required `maxNodes` field changes a constructed filters object.

### US-002: Full-graph browse and pathway queries

As a developer, I want filter-aware directory, hub, and pathway queries over the whole seed so that the Browse and Pathway panels never need client-side graph traversal.

**Acceptance Criteria:**
- [ ] New `frontend/src/db/browseQueries.ts` exports `BrowseDimension` as an alias of the existing `AtlasDimension` (`'Pathogen' | 'DrugClass' | 'Mechanism'`), plus `BrowseEntity`, `listBrowseEntities`, `getHubSubgraph`, `PathwayQueryResult`, and `getResistancePathway`; the dimension union is not duplicated.
- [ ] `BrowseEntity` is `{ id: string; name: string; label: BrowseDimension; geneCount: number; plasmidBorneCount: number; isPriority: boolean }`.
- [ ] The existing Atlas hub-summary query/helper is exported for reuse by `listBrowseEntities` (or extracted into a shared module) so Atlas and Browse cannot drift into different aggregate Cypher. Atlas keeps its public pagination, `filterText`, sorting, and zero-gene-hub behavior; Browse applies its own zero-gene exclusion and deterministic ordering after the shared query.
- [ ] `listBrowseEntities(dimension, filters)` issues exactly one Cypher request per call (no per-entity fan-out), respects `priorityOnly`, `minPrevalence`, and `includeStrictVariants` through the same active-prevalence semantics as `harborsFilter`, and:
  - `Pathogen`: counts distinct genes reachable by matching `HARBORS`; excludes non-priority pathogens when `priorityOnly` is true.
  - `DrugClass`: counts distinct genes linked by `CONFERS_RESISTANCE_TO` that also have at least one matching `HARBORS` edge from a pathogen passing the filters.
  - `Mechanism`: same, via `USES_MECHANISM`.
  - `plasmidBorneCount` counts the distinct genes in `geneCount` that have at least one matching plasmid-borne `HARBORS` edge for the active variant.
  - `isPriority` is the pathogen's flag for `Pathogen` and always `false` for `DrugClass`/`Mechanism`.
- [ ] `listBrowseEntities` excludes entities with `geneCount === 0`, sorts by `geneCount` descending, then case-insensitive `name` ascending, then `id` ascending. It performs no pagination and no `maxNodes` truncation.
- [ ] `getHubSubgraph(nodeId, label, filters, limit = queryLimits(filters.maxNodes).expansion)` reuses `expandNodeNeighborhood(nodeId, label, filters, limit)`, returns the same `GraphQueryResult` shape, and guarantees the hub node is present in `data.nodes` even when zero relationships match (fetch it with one label-specific node query in that case). An explicitly passed limit wins and supports low-budget tests.
- [ ] `getResistancePathway(pathogenId, drugClassId, filters, limit = queryLimits(filters.maxNodes).pathway)` matches the strict chain `(:Pathogen {id})-[h:HARBORS]->(:ResistanceGene)-[:CONFERS_RESISTANCE_TO]->(:DrugClass {id})` with the standard `HARBORS` filter on `h`. An explicitly passed limit wins.
- [ ] `getResistancePathway` limits the distinct pathway rows to the supplied `limit` (default `queryLimits(filters.maxNodes).pathway`) and only then `OPTIONAL MATCH`es `(g)-[u:USES_MECHANISM]->(m:Mechanism)`, so a gene with several mechanisms never consumes several pathway slots.
- [ ] `PathwayQueryResult extends GraphQueryResult` with `pathwayFound: boolean`. When no gene bridges the pair, it returns `pathwayFound: false`, `truncated: false`, a graph containing exactly the two endpoint nodes and zero rels, and no thrown error.
- [ ] When a pathway exists, the returned graph contains both endpoints, every bridging gene in the limited pathway set, every mechanism attached to those selected genes, and the corresponding `HARBORS`, `CONFERS_RESISTANCE_TO`, and `USES_MECHANISM` rels, with unique node and rel ids.
- [ ] New `frontend/src/db/__tests__/browseQueries.test.ts` runs in the node environment against `seed.fixture.json` via `initRelateNode` + `hydrateDatabase` and covers: all three dimensions; `priorityOnly` on/off; `includeStrictVariants` on/off; plasmid counts; zero-gene exclusion; deterministic ordering; `getHubSubgraph` hub-presence with a filter that matches nothing and with an explicit expansion budget of 1 passed as its fourth argument; a found pathway (`path_klebsiella_pneumoniae` → `drug_carbapenem`) including the `mech_antibiotic_inactivation` mechanism; an absent pathway (`path_citrobacter_freundii` → `drug_cephalosporin` with `priorityOnly: false`) returning endpoints only; and `truncated` when an explicit pathway limit of 1 is passed as the fourth argument.
- [ ] Directory counts agree with `getNodeDetails(...).harbors.matching` for the same Pathogen under identical filters.
- [ ] Runtime is verified once by logging `elapsed_ms` for each dimension against `frontend/public/data/amr_seed.json`; unit tests assert correctness, not wall-clock time.

### US-003: Complete the existing offline component-testing setup

As a developer, I want to extend the jsdom and React Testing Library setup delivered by the Atlas epic so the new panel and canvas components can be tested without a browser or network access.

**Acceptance Criteria:**
- [ ] Extend the existing `frontend/src/test/setupDom.ts`; do not create a duplicate setup module or repeat the Atlas dependency installation.
- [ ] The existing React 19-compatible `jsdom`, `@testing-library/react`, `@testing-library/dom`, and `@testing-library/user-event` devDependencies and lockfile entries are retained; no npm install or network access is required.
- [ ] `frontend/src/test/setupDom.ts` preserves its existing `window.matchMedia`, `ResizeObserver`, `IntersectionObserver`, `window.scrollTo`, and `Element.prototype.scrollTo` stubs and adds `HTMLElement.prototype.scrollIntoView`.
- [ ] The global Vitest `environment` stays `'node'` in `frontend/vite.config.ts`; component tests opt in with a `// @vitest-environment jsdom` docblock and import `setupDom.ts`.
- [ ] A new smoke component test renders a Needle `SegmentedControl` and a button, asserts both are in the document, and passes with no network access.
- [ ] Tests clean up the DOM between cases (RTL automatic cleanup or explicit `afterEach`).
- [ ] Existing test files need no changes and `npm test` stays green.

### US-004: Layout switcher, hierarchical guardrail, and gene-family clustering

As a user, I want to switch between force-directed, hierarchical, and circular layouts so that I can read the graph the way each question demands.

**Acceptance Criteria:**
- [ ] `GraphCanvasProps` gains required `layout: LayoutMode`, `onLayoutChange: (layout: LayoutMode) => void`, and `displayOptions: GraphDisplayOptions` props (no internal defaults), so `App.tsx` is the single source of truth for layout and display state.
- [ ] `GraphCanvas.tsx` exports `HIERARCHICAL_NODE_LIMIT = 250` and computes `effectiveLayout = layout === 'hierarchical' && nodes.size > HIERARCHICAL_NODE_LIMIT ? 'forceDirected' : layout`.
- [ ] `nvlOptions` is memoised on `[effectiveLayout, useWebGL, layoutOptions]` and contains `layout: effectiveLayout`, `layoutOptions`, `renderer`, `disableTelemetry: true`.
- [ ] `layoutOptions` is a memoised `LayoutOptions`: a single shared frozen `EMPTY_LAYOUT_OPTIONS = {}` when `effectiveLayout` is not hierarchical, and `{ direction: 'right', packing: 'bin' }` (plus `clusterBy` when enabled) when `effectiveLayout` is hierarchical. It is never `undefined`, and the >250 force-directed fallback receives the empty options.
- [ ] When `displayOptions.groupByGeneFamily` is true and the effective layout is hierarchical, `clusterBy` is passed. It is a memoised function closing over a `Map<nodeId, geneFamily>` built from the current `graphState.nodes`; only nodes labelled `ResistanceGene` with a non-empty string `geneFamily` are included; every other node id returns `undefined`.
- [ ] `clusterBy` and `layoutOptions` keep stable identities across renders that do not change nodes or display options; `npm run lint` reports no exhaustive-deps warning.
- [ ] When `nodes.size > HIERARCHICAL_NODE_LIMIT` and `layout === 'hierarchical'`, a closeable `Banner variant="info" hasIcon` appears inside `.graph-notices` stating that hierarchical layout is paused above 250 nodes, the current node count, and offering a `Switch to circular` action that calls `onLayoutChange('circular')`.
- [ ] The guardrail banner is absent when `nodes.size <= HIERARCHICAL_NODE_LIMIT`, when the requested layout is not hierarchical, or after it is dismissed; dismissal resets when the requested layout changes or the node count changes.
- [ ] A `SegmentedControl` labelled `Graph layout` with `hasOnlyIcons` and `size="small"` is rendered inside `.graph-controls` with three items: `forceDirected`, `hierarchical`, `circular`, each with a `description` tooltip (`Force-directed`, `Hierarchical`, `Circular`). `selected` is `effectiveLayout`; `onChange` calls `onLayoutChange`; every `SegmentedControl.Item` has `isDisabled={!isReady || nodes.size === 0}` (the parent has no disabled prop in the installed Needle API).
- [ ] Selecting a layout never calls into `db/queries` or changes `activeQuery`: `App` stores `layoutMode` with `useState`, and the existing query effect keeps its current `activeQuery`/`filters`/stable-setter/`status` dependencies without gaining `layoutMode`, `layoutPinned`, or `displayOptions`.
- [ ] `onLayoutDone` still calls `nvl.fit()` with all current node ids for every layout, and the WebGL notice at `nodes.size > CANVAS_NODE_LIMIT` is unchanged.
- [ ] `App.tsx` owns `layoutMode` (default `'forceDirected'`), `layoutPinned` (default `false`), and `displayOptions` (default `DEFAULT_GRAPH_DISPLAY_OPTIONS`), plus `handleLayoutChange` which sets both `layoutMode` and `layoutPinned = true`; it passes `layout`, `onLayoutChange`, and `displayOptions` to `GraphCanvas`.
- [ ] New `frontend/src/components/__tests__/GraphCanvas.layout.test.tsx` (jsdom) mocks `@neo4j-nvl/react`, forwards the ref to a fake `{ getNodes, fit, getScale, setZoom }`, and asserts: a supplied `layout="forceDirected"` reaches NVL with empty options; hierarchical passes `direction: 'right'` and `packing: 'bin'`; circular passes empty options; `clusterBy` maps ResistanceGene ids to families and returns `undefined` for pathogens when the toggle is on and is absent when off; the >250 guardrail banner and its circular action; absence at exactly 250 nodes; that `onLayoutDone` calls `fit` with all ids; that clicking a layout item calls `onLayoutChange` with that value; and that all three layout items are disabled with zero nodes.

### US-005: Maximum-nodes and gene-family controls in the Refine section

As a user, I want to raise the node budget and cluster genes by family so that I can intentionally scale beyond today's small result sets.

**Acceptance Criteria:**
- [ ] `ExplorerSidebarProps` gains `displayOptions: GraphDisplayOptions` and `onDisplayOptionsChange: (options: GraphDisplayOptions) => void`.
- [ ] A `Select` labelled `Maximum nodes` is added to the Refine section with options `100`, `250`, `500`, `1000` (labels `100`, `250`, `500`, `1,000`), `size="small"`, `isSearchable: false`, value from `filters.maxNodes`, and helper text explaining that it is an approximate graph size because each resistance pathway adds up to three nodes.
- [ ] Changing `Maximum nodes` calls `onFiltersChange({ ...filters, maxNodes })` and nothing else.
- [ ] A `Switch` labelled `Group genes by family` is added below `Include strict variants`, bound to `displayOptions.groupByGeneFamily`, with helper text explaining that related resistance genes cluster together in the hierarchical layout.
- [ ] Toggling the switch calls `onDisplayOptionsChange({ groupByGeneFamily })` and never calls `onFiltersChange`.
- [ ] `App.tsx` passes the `displayOptions` state introduced in US-004 plus its setter to `ExplorerSidebar`, and continues passing `displayOptions` to `GraphCanvas`; no duplicate display-options state is introduced.
- [ ] After raising `Maximum nodes` to 500 or 1000, the active query re-runs and `useNodeExpansion` uses the new expansion budget; the existing `>1000` WebGL notice still appears when expansion pushes `nodes.size` past `CANVAS_NODE_LIMIT`.
- [ ] New `frontend/src/components/__tests__/ExplorerSidebar.test.tsx` (jsdom) asserts: all three preset buttons still render with their descriptions; the `Maximum nodes` select exposes four options and emits the merged filters on change; the family switch reflects `isChecked` and emits the display options; the family switch does not emit `onFiltersChange`; and all controls are disabled when `disabled` is true.
- [ ] Existing test suites pass unchanged.

### US-006: Sidebar mode tabs and the full entity browser

As a user, I want to browse every pathogen, drug class, and mechanism so that I can start exploring without guessing search terms.

**Acceptance Criteria:**
- [ ] `frontend/src/queryPresets.ts` adds `{ type: 'browseHub'; nodeId: string; label: BrowseDimension; name: string }` to `ActiveQuery`; `DEFAULT_ACTIVE_QUERY`, preset/search variants, and the existing Atlas `hub` variant (`hubId`, `hubName`, `dimension`) remain unchanged.
- [ ] `executeActiveQuery` routes `browseHub` to `getHubSubgraph(nodeId, label, filters)` and returns its `GraphQueryResult` unchanged; the existing Atlas `hub` route continues calling `getFullHubSubgraph(hubId, dimension, filters, 100)` so Atlas behavior is not regressed.
- [ ] `getActiveViewTitle` returns `Hub: {name}` for `browseHub` and preserves the existing `Hub: {hubName}` title for Atlas `hub` queries.
- [ ] `ExplorerSidebar` gains local `mode: 'presets' | 'browse'` (default `'presets'`) rendered with Needle `Tabs` (`size="small"`, `fill="filled"`), tabs labelled `Presets` and `Browse`, and one `TabPanel` each. `Presets` keeps the current preset list, search badge, and descriptions unchanged.
- [ ] `Pathway` is not part of this story; US-007 extends the mode union and adds its tab/panel.
- [ ] New `frontend/src/components/EntityBrowserPanel.tsx` exports `EntityBrowserPanel` with props `{ filters: QueryFilters; disabled: boolean; onSelectEntity: (entity: BrowseEntity) => void }`.
- [ ] The panel has a `SegmentedControl` for `Pathogens | Drug Classes | Mechanisms` (values `Pathogen`, `DrugClass`, `Mechanism`), a `TextInput` filter, a result count line (`N matching pathogens`), and a scrollable list.
- [ ] The list queries `listBrowseEntities(dimension, filters)` once per `(dimension, filters)` change, ignores stale responses with a generation guard, and shows a `Skeleton`/loading row while in flight, an inline error banner on failure, and an explicit empty state when zero entities match.
- [ ] The `TextInput` filters client-side, case-insensitively and trimmed, over the already-fetched list and never issues a new query.
- [ ] Each item is a native `<button type="button">` inside a list with `aria-label="Browse {dimension}"`, showing the entity name, a `★` only for `isPriority`, a `{geneCount} genes` badge, and muted `{plasmidBorneCount} plasmid-borne` text.
- [ ] Clicking an item calls `onSelectEntity(entity)` exactly once; Enter and Space activate it natively; focus is visible and follows DOM order.
- [ ] `ExplorerSidebar` renders `EntityBrowserPanel` in the `Browse` panel and forwards `onSelectEntity` to `onQueryChange({ type: 'browseHub', nodeId: entity.id, label: entity.label, name: entity.name })`.
- [ ] `App.tsx` extends its existing `handleQueryChange(query)` rather than replacing it: it still sets the active query and switches to Canvas for every query; when `query.type === 'browseHub'` and `!layoutPinned`, it also sets `layoutMode` to `'circular'`; Atlas `hub`, preset, and search variants do not change the layout.
- [ ] In the query effect's success branch, after `replaceGraph(result.data)`, `App` selects `query.hubId` for an Atlas `hub` or `query.nodeId` for a `browseHub` only when that node exists in `result.data.nodes`; selection runs at most once per result and never inside a render.
- [ ] Either hub variant with zero relationships still renders its hub node and opens `InspectorDrawer` on it.
- [ ] Filter changes while `browseHub` is active re-run `getHubSubgraph` and refresh the browser counts without reverting to a preset; filter changes on an Atlas `hub` retain its fixed 100-relationship query.
- [ ] New `frontend/src/components/__tests__/EntityBrowserPanel.test.tsx` (jsdom) mocks `../db/browseQueries` and asserts: initial dimension query args; dimension switching re-queries; filter text narrows the list without another query; priority star presence/absence; gene and plasmid badges; click and keyboard activation; loading, error, and empty states; and stale-response ignoring via deferred promises.
- [ ] `frontend/src/__tests__/queryPresets.test.ts` gains `browseHub` coverage for routing to `getHubSubgraph`, result passthrough, and `getActiveViewTitle`; existing Atlas `hub` coverage remains and still asserts the fixed limit of 100.
- [ ] New `frontend/src/components/__tests__/ExplorerSidebar.test.tsx` cases assert `Presets` is the default tab, switching to `Browse` mounts the panel, and preset buttons still call `onQueryChange` with the preset variant.

### US-007: Pathogen → Drug Class pathway finder

As a user, I want to trace how a pathogen resists a specific drug class so that I can answer the core AMR question in one step.

**Acceptance Criteria:**
- [ ] `ActiveQuery` gains `{ type: 'pathway'; pathogenId: string; drugClassId: string; pathogenName: string; drugClassName: string }`.
- [ ] `executeActiveQuery` routes the `pathway` variant to `getResistancePathway(pathogenId, drugClassId, filters)` and returns `PathwayQueryResult`.
- [ ] `getActiveViewTitle` returns `Pathway: {pathogenName} → {drugClassName}`.
- [ ] `ExplorerSidebar` extends its mode union to `'presets' | 'browse' | 'pathway'`, adds the `Pathway` tab, and renders `PathwayFinderPanel` in its `TabPanel`. `ExplorerSidebarProps` gains `pathwayFound: boolean | null`.
- [ ] New `frontend/src/components/PathwayFinderPanel.tsx` exports `PathwayFinderPanel` with props `{ filters, disabled, activeQuery, pathwayFound, onTracePathway }`, where `onTracePathway` receives `{ pathogenId, drugClassId, pathogenName, drugClassName }`.
- [ ] The panel renders two searchable Needle `Select` controls (`isSearchable: true`) labelled `Pathogen` and `Drug class`, populated from `listBrowseEntities('Pathogen', filters)` and `listBrowseEntities('DrugClass', filters)`, refreshed when filters change, with loading and error states.
- [ ] `Trace pathway` is a `FilledButton` disabled until both values are selected, while `disabled` is true, or while options are loading. Selecting a value clears any previous empty-pathway notice.
- [ ] Submitting calls `onTracePathway` with the four values.
- [ ] `App.tsx` handles the pathway variant in `handleQueryChange` by setting `layoutMode = 'hierarchical'` and `layoutPinned = true` before the query runs, while preserving the existing switch to Canvas.
- [ ] `QueryUiState` gains `pathwayFound: boolean | null`, reset to `null` on `start`, set from `result.pathwayFound` on `success` only for pathway queries, and passed to `ExplorerSidebar`.
- [ ] When `pathwayFound === false` and `activeQuery` is the pathway currently selected in the panel, the panel shows a `Banner variant="info" hasIcon` explaining that no resistance gene under the current filters bridges those two entities and suggesting a lower `Minimum prevalence` or turning off `Priority pathogens only`. The banner disappears when the filters or selection change.
- [ ] When `pathwayFound === true`, the panel shows a short summary (`N resistance genes · M mechanisms`) derived from the rendered graph, or an equivalent deterministic count passed down from `App`.
- [ ] The browser-driven `Klebsiella pneumoniae` → `carbapenem` path renders `Pathogen → ResistanceGene → DrugClass` left-to-right with the connected `Mechanism` node(s).
- [ ] New `frontend/src/components/__tests__/PathwayFinderPanel.test.tsx` (jsdom) mocks `../db/browseQueries` and asserts: option loading per dimension; submit disabled until both are set; payload shape; empty-pathway banner shown only for the matching active query; banner cleared on new selection; loading and error states.
- [ ] `frontend/src/__tests__/queryPresets.test.ts` adds pathway routing and title coverage.

### US-008: Styling, dark mode, and full verification

As a user, I want the new controls to stay legible and stable in both themes so that the extra density does not make the sidebar or canvas harder to use.

**Acceptance Criteria:**
- [ ] `frontend/src/App.css` gains styles for `.layout-controls`, `.sidebar-mode-tabs`, `.entity-browser`, `.entity-browser-list`, `.entity-browser-item`, `.entity-browser-badge`, `.pathway-finder-form`, and `.pathway-empty-notice`, using only existing `--theme-color-*`, `--theme-shadow-*`, `--border-color-*`, and `--border-radius-*` tokens for chrome.
- [ ] `.entity-browser-list` is capped (`max-height` between 16rem and 20rem) with `overflow-y: auto`; the sidebar itself keeps scrolling and `.sidebar-data-note` remains the last element, fully visible and never overlapped.
- [ ] `.graph-controls` may wrap (`flex-wrap: wrap`, `max-width: calc(100% - 2rem)`) so the layout control and the existing fit/zoom/clear buttons never overflow at 320 px; the layout control stays reachable by keyboard.
- [ ] Hover, focus-visible, selected, and disabled states are visually distinct in light and dark themes; focus rings are never removed.
- [ ] The entity list scrolls independently on desktop and collapses to the existing single-column mobile layout at `max-width: 45rem`; no horizontal scrolling appears at 320 px.
- [ ] Long entity names (for example `ADC beta-lactamases pending classification for carbapenemase activity`) wrap without clipping the gene badge.
- [ ] `npm run build` and `npm run smoke:preview` pass with the new code, confirming the static build boots without console errors.
- [ ] The manual verification checklist below is executed and its result recorded in the story notes.

**Manual verification checklist:**
1. `cd frontend && npm run dev`; wait for WASM hydration; confirm the landing graph is still `Superbug Hubs` with `Maximum nodes = 100` and force-directed layout, with the same nodes, relationships, selection, and filters as before; only the intentional new controls differ in the surrounding chrome.
2. In the canvas toolbar, switch Force → Hierarchical → Circular and confirm each re-lays out, auto-fits on `onLayoutDone`, and keeps the selected node selected without changing the node count.
3. Raise `Maximum nodes` to 500 and confirm the graph grows; switch to Hierarchical and confirm the 250-node guardrail banner appears and `Switch to circular` works.
4. Enable `Group genes by family`, switch to Hierarchical on a graph below 250 nodes, and confirm genes of the same family sit together.
5. Open `Browse`, filter for `Acinetobacter baumannii`, confirm its gene/plasmid counts, click it, and confirm the canvas loads its neighbourhood in Circular with `InspectorDrawer` open on it.
6. While viewing that hub, change `Minimum prevalence` and confirm the hub graph and the browser counts both refresh.
7. Open `Pathway`, choose `Klebsiella pneumoniae` + `carbapenem`, click `Trace pathway`, and confirm a left-to-right hierarchical graph with genes and mechanisms.
8. Choose a pair with no bridge (for example `Citrobacter freundii` + `cephalosporin` with `Priority pathogens only` off) and confirm the empty-pathway banner appears while the two endpoints remain on the canvas.
9. Toggle light/dark theme and confirm tabs, selects, the entity list, badges, and banners remain legible.
10. Open Atlas and confirm its directory, counts, thumbnails, pagination, and card-to-Canvas Inspector handoff still work; Atlas thumbnails remain capped at 30 neighbors and its card handoff at 100 relationships regardless of `maxNodes`.

## Functional Requirements

- FR-1: The app must offer exactly three graph layouts: `forceDirected` (default), `hierarchical`, and `circular`.
- FR-2: Switching layout must not re-run any graph query and must not clear the selected node.
- FR-3: The hierarchical layout must use `direction: 'right'` and `packing: 'bin'`.
- FR-4: Gene-family clustering must apply only to the hierarchical layout, must be opt-in, and must never create or remove graph nodes.
- FR-5: Hierarchical layout must be suppressed above 250 nodes, with a visible explanation and a one-click switch to circular; the requested layout must be retained so it resumes automatically below the threshold.
- FR-6: `maxNodes` must offer exactly `100`, `250`, `500`, and `1000`, defaulting to `100`.
- FR-7: At `maxNodes: 100`, existing search, expansion, and superbug-hub queries must return exactly the same rows and truncation flags as before this epic; Atlas fixed-limit behavior must also remain unchanged.
- FR-8: `maxNodes` must drive search, expansion, superbug-hub, Browse hub, and pathway budgets strictly through `queryLimits`; Atlas cards and Atlas card-to-Canvas handoffs keep their explicit 30/100 limits.
- FR-9: `groupByGeneFamily` must be display-only state and must never be sent to Cypher or re-trigger the active query.
- FR-10: The Explore section must offer `Presets`, `Browse`, and `Pathway` modes, defaulting to `Presets`.
- FR-11: `Browse` must list every Pathogen, Drug Class, and Mechanism that has at least one matching gene under the active filters.
- FR-12: Browse entries must be sorted by matching gene count descending with deterministic name/id tie-breaks.
- FR-13: Browse text filtering must be client-side, trimmed, and case-insensitive.
- FR-14: Each browse entry must show name, priority marker, matching gene count, and matching plasmid-borne count.
- FR-15: Selecting a browse entry must dispatch `browseHub`, load its hub subgraph, select the hub, open the inspector, switch to Canvas, and — when the user has not manually chosen a layout — use circular layout.
- FR-16: The `Pathway` mode must offer searchable Pathogen and Drug Class selectors and a submit action disabled until both are chosen.
- FR-17: A pathway query must use the strict `HARBORS` → `CONFERS_RESISTANCE_TO` chain with attached `USES_MECHANISM` nodes; no inferred or plasmid-co-location bridges.
- FR-18: A pathway query must switch the canvas to hierarchical layout with a left-to-right flow from pathogen to drug class.
- FR-19: When no pathway exists, the app must show an explicit empty-pathway message and must not throw, blank the canvas, or leave stale pathway nodes behind.
- FR-20: Changing `priorityOnly`, `minPrevalence`, or `includeStrictVariants` must refresh browse counts, pathway options, and the active graph result.
- FR-21: Every new async query must guard against stale responses and post-unmount state updates.
- FR-22: All new controls must be keyboard operable with visible focus and accessible names.
- FR-23: All new UI must use Needle theme tokens and remain legible in light and dark themes.
- FR-24: All behaviour must run locally against `@relate/relate-wasm`; no new endpoints, network calls, or data files.
- FR-25: The existing Atlas `hub` variant and its fixed 100-relationship handoff must remain distinct from `browseHub`; Atlas directory, card, pagination, theme, and Inspector behavior must not regress.

## Non-Goals

- No synthetic `:GeneFamilyCluster` super-nodes, no double-click-to-unpack, no `NodeLabel`/`LABEL_COLORS`/legend/inspector changes.
- No force-directed clustering (`clustering.clusterBy`) and no cluster outlines or halos.
- No second-hop hub expansion beyond `expandNodeNeighborhood` semantics; deeper exploration stays in the existing double-click expansion path.
- No plasmid co-location, shared-family, or inferred pathway bridges; no max-path-length control.
- No changes to Atlas public behavior or its fixed query limits. Reuse the existing `AtlasDimension` and Atlas hub-summary query/helper (or extract a shared equivalent) rather than duplicating aggregate Cypher; no additional `nvlStyling.ts` extraction is needed.
- No persistence of layout, `maxNodes`, toggle state, or active tab across sessions.
- No virtualized entity list and no pagination for the browser.
- No backend, ETL, seed-schema, or data-file changes.
- No Playwright, Cypress, visual-regression, or network-dependent tests.
- No change to the default landing view, default filters (other than the additive `maxNodes`), default theme, or static Vite build/deployment format; the emitted bundles will naturally include the new code.

## Technical Considerations

- **`maxNodes` is a row budget, not a hard distinct-node cap.** A single pathway row can add three nodes plus rels. The control is labelled `Maximum nodes` with helper text; tests assert the resolved `$limit` values, never exact node counts.
- **`layoutOptions` identity matters.** `InteractiveNvlWrapper` re-applies layout and options through effects. Use `useMemo` for both, and pass the shared frozen `{}` for non-hierarchical layouts so a stale `clusterBy` cannot survive a layout switch.
- **`clusterBy` gets only a node id.** Build `Map<nodeId, geneFamily>` from `graphState.nodes` inside a `useMemo` keyed on `[nodes, displayOptions.groupByGeneFamily]`. With 552 families, do not compute families inside the callback.
- **Guardrail state model.** `App` keeps the *requested* layout. `GraphCanvas` derives the *effective* layout. That keeps the toolbar honest (`selected={effectiveLayout}`) while letting hierarchical resume when the graph shrinks.
- **Pathway pagination trap.** `OPTIONAL MATCH` on mechanisms multiplies rows. Limit the distinct pathway chain first, then attach mechanisms.
- **Do not widen the query effect for display state.** `groupByGeneFamily` deliberately lives outside `QueryFilters`; adding it to `filters` would reset the canvas and drop expansions on every toggle.
- **Preserve the 3-argument call at the `100` tier.** `frontend/src/__tests__/queryPresets.test.ts` asserts `expandNodeNeighborhood(id, label, filters)` exactly; deriving the default inside `queries.ts` (not in the caller) keeps that assertion valid.
- **Atlas/Browse coexistence.** Keep the existing Atlas `hub` route and its explicit 100 limit unchanged. Add `browseHub` for the new configurable `getHubSubgraph` path, and reuse the Atlas dimension type and hub-summary aggregate helper so both directories share filter semantics without sharing their different zero-count/pagination policies.
- **Fixture limits.** `seed.fixture.json` cannot prove scale. Assert `$limit` parameters with a mocked `relateClient` for scaling, and use the fixture for semantics. Optional explicit `limit` parameters on `getHubSubgraph` and `getResistancePathway` make limit-1 fixture tests possible.
- **jsdom + WASM.** Query tests stay in the node environment; component tests mock `db/browseQueries` so jsdom never instantiates WASM. Extend the existing Atlas `setupDom.ts` with `HTMLElement.prototype.scrollIntoView`; do not reinstall the testing stack.
- **NDL API verification.** Confirm `SegmentedControl.Item` `value` typing and `Tabs.TabPanel` props against the installed 5.5.5 typings before coding. Both are present; do not hand-roll a third pattern.
- **Sidebar height.** `.explorer-sidebar` already scrolls with `justify-content: space-between`. Cap the entity list height rather than making the whole sidebar content a scroll container, so `.sidebar-data-note` does not move.
- **Performance.** Directory aggregation runs once per `(dimension, filters)`; pathway and hub queries run once per submit/selection. With 13,246 `HARBORS` edges, one aggregation per dimension should stay well under 100 ms; verify once with `elapsed_ms` logging, not in assertions.

## Success Metrics

- 100% of the 413 pathogens, 53 drug classes, and 8 mechanisms with at least one matching gene are reachable from `Browse` without typing a search term.
- A user can go from a cold start to the `Klebsiella pneumoniae` → `carbapenem` pathway in four interactions: open the Pathway tab, choose the pathogen, choose the drug class, and submit.
- Changing `Maximum nodes` from 100 to 1,000 changes the resolved query limits exactly per the table, with no unhandled errors and no layout re-runs caused by unrelated state.
- Hierarchical layout never stalls the UI above 250 nodes; the guardrail banner appears within one render.
- Toggling gene-family clustering changes only cluster placement, never the node or relationship count.
- Zero regressions in existing preset, Atlas, query, filter, transform, inspector, hydration, and smoke checks.
- All per-story gates pass; `npm run build` and `npm run smoke:preview` pass on the final story.

## Open Questions

- Should `layoutMode` and `maxNodes` persist in `localStorage` next to `amr-theme`? Current answer: no, session-only, to keep the default landing view reproducible.
- Should the 250-node guardrail fall back to `circular` instead of `forceDirected` for hub-shaped graphs? Currently force-directed plus an explicit circular action.
- Should `Browse` show a plasmid-share percentage (like the Atlas metrics) in addition to the count? Currently count only.
- Should the pathway finder support Drug Class → Pathogen direction or mechanism-to-drug-class queries? Out of scope for this epic.
- Should hub loading include carrier pathogens for Drug Class/Mechanism hubs (a second hop)? Deferred; double-click expansion covers it today.