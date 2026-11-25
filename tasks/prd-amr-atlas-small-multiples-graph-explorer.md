# PRD: AMR Atlas — Small Multiples Graph Explorer

## Overview
Add an **Atlas view** to the AMR Graph Explorer so users can browse, compare, and open the entire CARD dataset (~6,900 nodes) instead of being limited to three curated presets and one 100-node canvas. The Atlas is a paginated grid of "small multiples": one card per biological hub (Pathogen, Drug Class, Mechanism), each showing a static thumbnail of that hub's ego-network plus clinical metrics (matching gene count, plasmid-borne count and share). Clicking a card opens that hub's fuller ego-network in the existing interactive Canvas and selects the hub so `InspectorDrawer` opens on it.

The feature runs entirely in the browser against `@relate/relate-wasm`, adds no backend, and must not regress the existing Canvas, presets, filters, theme, static build, or smoke test.

## Goals
- Let users browse 100% of Pathogen, Drug Class, and Mechanism hubs, not just curated presets.
- Render dozens of thumbnails without exhausting WebGL contexts or leaking NVL instances.
- Keep one source of truth for visual encoding (colors, plasmid highlighting, compact sizing) between Canvas and Atlas.
- Make every Atlas metric and thumbnail respect the existing `QueryFilters` (`priorityOnly`, `minPrevalence`, `includeStrictVariants`).
- Provide a one-click, accessible handoff from an Atlas card into the interactive Canvas with the hub selected.
- Preserve existing default behavior: app starts in Canvas with current presets and smoke checks unchanged.
- Keep all tests offline using the existing synthetic fixture.

## Quality Gates

Run from the `frontend/` directory. These commands must pass for every user story:
- `npm run typecheck` — TypeScript project build check
- `npm run lint` — ESLint
- `npm test` — Vitest (`vitest run --passWithNoTests`)
- `npm run build` — `tsc -b && vite build`

Additional gate for the final story (US-008):
- `npm run smoke:preview` — builds and runs the static preview smoke test

UI verification note: no browser-automation skill is installed in this repo. UI behavior is covered by jsdom component tests plus the manual verification checklist in US-008; do not add Playwright or network-dependent tests.

## Technical Baseline (verified in this repo)
- `GraphData` is `{ nodes: GraphNode[]; rels: GraphRel[] }` — the field is `rels`, not `relationships` (`frontend/src/types/amr.ts`).
- `expandNodeNeighborhood(nodeId, label, filters, limit)` already implements the required ranking and filter semantics per label, including plasmid-related filtering via `isPlasmidBorne`. Reuse it for card graphs and hub handoff rather than writing new Cypher.
- `StaticPictureWrapper` props are `{ nodes, rels, nvlOptions, width, height, format }`. It renders `null` until the snapshot is ready and exposes no loading callback. Its own docs require `disableWebGL: true` (or batched mounting) when showing many pictures. `NvlOptions.layout` accepts `'circular'`.
- Vitest currently runs with `environment: 'node'` and no DOM libraries (`frontend/vite.config.ts`). Component tests need a per-file jsdom environment and new dev dependencies.
- The synthetic fixture `frontend/src/db/__tests__/fixtures/seed.fixture.json` is tiny (3 pathogens, 3 drug classes, 2 mechanisms, 4 HARBORS edges). Pagination tests must use small `pageSize` overrides; do not inflate the fixture unless a specific case is impossible.
- `@neo4j-ndl/react` 5.5.5 exposes `Tabs`, `Select`, `Skeleton`, `ReadOnlyTag`, `GraphLabel`, `TextInput`; it has no pagination component. Build the footer from Needle buttons/`IconButton`.
- Theme tokens are `--theme-color-neutral-*`, `--theme-color-primary-*`, `--theme-shadow-*`, `--border-radius-*`, used throughout `frontend/src/App.css`.
- `App.tsx` re-runs `executeActiveQuery(activeQuery, filters)` whenever `activeQuery` or `filters` change. The handoff must integrate with this effect (US-007), not fight it.

## User Stories

### US-001: Extract shared NVL styling helpers
As a developer, I want node/relationship NVL styling in one shared module so that Atlas thumbnails and the Canvas use identical visual encoding without duplicated logic.

**Acceptance Criteria:**
- [ ] `frontend/src/graph/nvlStyling.ts` exports `toHarborsPrevalence`, `toNvlNode`, `toNvlRelationship`, `NON_PRIORITY_PATHOGEN_COLOR`, `DEFAULT_RELATIONSHIP_COLOR`, `HARBORS_COLOR`, and `PLASMID_HARBORS_COLOR`.
- [ ] `LABEL_COLORS` continues to come from `frontend/src/types/amr.ts`; it is not duplicated in the new module.
- [ ] `toNvlNode(node, { selectedNodeId = null, compact = false } = {})` reproduces current `GraphCanvas` output exactly when `compact` is false (same color, caption, size 18 for non-priority pathogens and 26 otherwise, same `selected` flag).
- [ ] With `compact: true`, `toNvlNode` omits the caption and sets size to 10 for non-priority pathogens and 15 otherwise.
- [ ] `toNvlRelationship(rel, filters, { compact = false } = {})` reproduces current color/width rules, keeps plasmid-borne `HARBORS` edges purple, and with `compact: true` omits captions and sets width 1 while preserving colors.
- [ ] `frontend/src/components/GraphCanvas.tsx` imports these helpers, removes its local copies, and leaves `GraphLegend` rendering unchanged.
- [ ] New `frontend/src/graph/__tests__/nvlStyling.test.ts` covers priority vs non-priority sizing, selected state, plasmid vs non-plasmid `HARBORS` colors, default non-HARBORS color, and compact caption/size behavior.
- [ ] A Canvas-equivalent node/relationship produces byte-identical NVL objects before and after the refactor (asserted in the new test with explicit expected objects).

### US-002: Enable offline component testing
As a developer, I want jsdom and React Testing Library configured so that Atlas components can be tested without a browser or network.

**Acceptance Criteria:**
- [ ] `frontend/package.json` devDependencies add React 19-compatible versions of `jsdom`, `@testing-library/react`, `@testing-library/dom`, and `@testing-library/user-event`; the lockfile is updated.
- [ ] `frontend/src/test/setupDom.ts` provides the browser stubs Needle components need: `window.matchMedia`, `ResizeObserver`, `IntersectionObserver`, and `window.scrollTo`.
- [ ] Component tests opt into jsdom with a `// @vitest-environment jsdom` docblock and import `setupDom.ts`; the global Vitest environment stays `node` so WASM and relate tests are unaffected.
- [ ] A smoke component test renders a Needle `ReadOnlyTag` and an accessible button, asserts they are in the document, and passes.
- [ ] Running the suite requires no network access and existing test files need no edits.
- [ ] Tests clean up the DOM between cases (RTL automatic cleanup or explicit `afterEach`).

### US-003: Atlas directory and ego-network queries
As a user, I want filter-aware hub summaries and bounded ego-networks so that every Atlas card shows accurate, current information.

**Acceptance Criteria:**
- [ ] `frontend/src/db/atlasQueries.ts` exports `AtlasDimension = 'Pathogen' | 'DrugClass' | 'Mechanism'`, `AtlasSortKey = 'geneCount' | 'plasmidCount' | 'name'`, `AtlasHubSummary`, `AtlasDirectoryOptions`, `AtlasDirectoryPage`, `getAtlasDirectory`, `getAtlasDimensionCounts`, `getAtlasCardGraph`, and `getFullHubSubgraph`.
- [ ] `AtlasHubSummary` is `{ id: string; name: string; label: AtlasDimension; isPriority: boolean; geneCount: number; plasmidBorneCount: number; plasmidSharePct: number }`; `isPriority` is always `false` for `DrugClass` and `Mechanism`.
- [ ] `getAtlasDirectory(dimension, filters, { sortBy = 'geneCount', page = 1, pageSize = 12, filterText = '' } = {})` returns `{ items, totalCount, page, pageSize, totalPages }`.
- [ ] Directory behavior per dimension:
  - `Pathogen`: count distinct genes reachable by matching `HARBORS` edges from that pathogen.
  - `DrugClass`: count distinct genes linked by `CONFERS_RESISTANCE_TO` that also have at least one matching `HARBORS` edge from a pathogen.
  - `Mechanism`: count distinct genes linked by `USES_MECHANISM` that also have at least one matching `HARBORS` edge from a pathogen.
- [ ] `geneCount` counts distinct genes passing the active filter (`priorityOnly`, `minPrevalence`, `includeStrictVariants`), using the same active-prevalence semantics as `activePrevalence`/`passesFilters`.
- [ ] `plasmidBorneCount` counts the subset of those genes with at least one matching `HARBORS` edge where `isPlasmidBorne` is true for the active variant; `plasmidSharePct` is `plasmidBorneCount / geneCount * 100` rounded to one decimal, and exactly `0` when `geneCount` is 0.
- [ ] `priorityOnly: true` removes non-priority Pathogen hubs and prevents non-priority pathogens from contributing genes to Drug Class/Mechanism counts.
- [ ] `filterText` is trimmed and matched case-insensitively as a substring of the hub name; it affects `items`, `totalCount`, and `totalPages`.
- [ ] Sorting is deterministic: descending for `geneCount`/`plasmidCount`, case-insensitive ascending for `name`, with a `name` then `id` tie-break. Page is clamped to at least 1 and to the last page when it exceeds `totalPages`; an empty result returns `items: []`, `totalCount: 0`, `totalPages: 0`.
- [ ] `getAtlasDimensionCounts(filters)` returns counts for all three dimensions without applying `filterText`, using one query (not one request per hub).
- [ ] `getAtlasCardGraph(hubId, dimension, filters, maxNeighbors = 30)` returns `GraphData` with the hub node always present, plus at most `maxNeighbors` matching relationships from `expandNodeNeighborhood`, deduplicated; `rels` is used, not `relationships`.
- [ ] `getFullHubSubgraph(hubId, dimension, filters, limit = 100)` returns `GraphData` with the hub node always present plus `expandNodeNeighborhood` results, deduplicated, even when the filters match zero edges (node-only graph).
- [ ] The directory query for one dimension completes in under 100 ms against the full seed, verified once by logging `elapsed_ms` during the real-seed test run; unit tests assert correctness, not wall-clock time.
- [ ] New `frontend/src/db/__tests__/atlasQueries.test.ts` runs offline against `seed.fixture.json` using `initRelateNode`/`hydrateDatabase` like `queries.test.ts`, and covers all three dimensions, both sorts plus name sort, `filterText`, pagination with `pageSize: 2`, page clamping, empty results, `priorityOnly`, strict-variant switching, plasmid counts/shares, dimension counts, and bounded card/hub graphs.
- [ ] Directory gene/plasmid counts agree with `getNodeDetails(...).harbors.matching` / `.plasmidBorne` for the same Pathogen under identical filters.

### US-004: Small multiple card
As a user, I want each hub rendered as a compact card with a graph fingerprint and clinical metrics so that I can compare hubs at a glance.

**Acceptance Criteria:**
- [ ] `frontend/src/components/AtlasCard.tsx` exports `AtlasCard` with props `{ summary: AtlasHubSummary; filters: QueryFilters; onSelectHub: (summary: AtlasHubSummary) => void }`.
- [ ] The card fetches `getAtlasCardGraph(summary.id, summary.label, filters, 30)` once per distinct `(id, label, filters)` and renders `StaticPictureWrapper` with `nodes`, `rels`, `width={480}`, `height={300}`, `format="svg"`, and `nvlOptions={{ layout: 'circular', disableWebGL: true, disableTelemetry: true }}`.
- [ ] Thumbnail nodes/relationships use `toNvlNode`/`toNvlRelationship` with `compact: true`; captions are absent and plasmid-borne `HARBORS` edges remain purple.
- [ ] The thumbnail sits in a fixed 16:10 box so the card does not change size when the snapshot resolves.
- [ ] The card header shows the hub name, its dimension label color-coded with `LABEL_COLORS` (via `GraphLabel` or a token-driven class), and a `Priority` `ReadOnlyTag` only when `summary.isPriority` is true.
- [ ] A metric row shows matching gene count and plasmid-borne count plus share, e.g. `128 genes · 47 plasmid-borne (36.7%)`.
- [ ] The card is a native `<button type="button">` with `aria-label="Open {name} in Canvas"`, visible hover elevation and focus-visible ring; click, Enter, and Space each call `onSelectHub(summary)` exactly once.
- [ ] While the card query is in flight, a Needle `Skeleton` or equivalent placeholder is shown; no error is thrown into the parent.
- [ ] If the query fails, an inline error message appears and the card remains activatable.
- [ ] If the resulting graph has zero relationships, the card shows `No matching relationships for current filters` instead of an empty thumbnail, and remains activatable.
- [ ] State updates after unmount are guarded; re-rendering with an equal filter object does not re-query.
- [ ] `frontend/src/components/__tests__/AtlasCard.test.tsx` mocks `StaticPictureWrapper`, asserts the props passed (nodes/rels present, `disableWebGL: true`, `layout: 'circular'`, compact styling), and covers title, label, priority tag absence/presence, metric text, loading skeleton, error, empty state, click callback, and keyboard activation.

### US-005: Atlas grid, controls, and pagination
As a user, I want a sortable, filterable, paginated grid of all hubs so that I can browse the whole database page by page.

**Acceptance Criteria:**
- [ ] `frontend/src/components/AtlasView.tsx` exports `AtlasView` with props `{ filters: QueryFilters; isReady: boolean; onSelectHub: (summary: AtlasHubSummary) => void }`.
- [ ] Dimension tabs (`Pathogens`, `Drug Classes`, `Mechanisms`) show per-dimension counts from `getAtlasDimensionCounts(filters)` as badges; the active tab is `Pathogen` by default and marked with `aria-selected`/equivalent tab semantics.
- [ ] A sort `Select` offers `Most resistance genes`, `Most plasmid-borne`, and `Name (A–Z)`, mapping to `geneCount`, `plasmidCount`, and `name`, defaulting to `geneCount`.
- [ ] A quick-filter `TextInput` filters hub names, is trimmed, and is debounced no longer than 250 ms; clearing it restores the full list.
- [ ] A page-size `Select` offers 12 and 24 per page, defaulting to 12.
- [ ] The grid uses `repeat(auto-fill, minmax(280px, 1fr))` and renders exactly the current page's `AtlasCard`s (no extra mounted cards).
- [ ] A footer shows `Previous`, `Page X of Y`, and `Next`, with `Previous` disabled on page 1 and `Next` disabled on the last page, plus `Showing A–B of N`.
- [ ] Page resets to 1 whenever dimension, sort key, `filterText`, page size, or the `filters` object changes.
- [ ] While the directory query is in flight, a skeleton grid or loading indicator is shown; stale responses are ignored (request generation guard or `AbortController`).
- [ ] When `isReady` is false, the view shows a disabled/loading state and issues no queries.
- [ ] When `totalCount` is 0, an empty-state message explains that no hubs match the current filters/search.
- [ ] Exhaustive-deps lint remains clean; the directory is queried once per state change, not once per card.
- [ ] `frontend/src/components/__tests__/AtlasView.test.tsx` mocks `../db/atlasQueries` and verifies dimension switching (including query args), sort argument, debounced quick filter with fake timers, pagination next/previous and range text, page clamping, page reset on filter/sort/dimension/page-size change, count badges, empty state, loading state, page-size switch, and `onSelectHub` propagation from a card.

### US-006: Canvas/Atlas view switcher
As a user, I want to switch between Canvas and Atlas without losing my filters or theme so that both exploration modes feel like one app.

**Acceptance Criteria:**
- [ ] `TopNavBar` accepts `viewMode: 'canvas' | 'atlas'` and `onViewModeChange`, and renders an accessible segmented control (Needle `Tabs` or two-button group) labelled `Canvas` and `Atlas`, disabled while `disabled` is true.
- [ ] `App.tsx` owns `viewMode` with default `'canvas'`, so existing default behavior, tests, and smoke checks are unchanged.
- [ ] In `atlas` mode, `App` renders `AtlasView` inside `main.app-main` with `filters`, `isReady={status === 'ready'}`, and the handoff callback; `GraphCanvas` and `InspectorDrawer` are not rendered.
- [ ] In `atlas` mode, the workspace heading reads `Atlas` with a short description, and the canvas node/relationship count tags are not shown.
- [ ] `ExplorerSidebar` stays mounted in both modes; changing filters updates the same `filters` state consumed by `AtlasView`.
- [ ] Selecting a preset in `ExplorerSidebar` while in Atlas mode switches `viewMode` to `'canvas'` and applies that preset as the active query.
- [ ] Theme state and the `ndl-theme-*` wrapper are unchanged by mode switching.
- [ ] `TopNavBar` has a component test covering rendered labels, active state, callback invocation, and disabled state; no wasm-dependent App test is required for this story.

### US-007: Card-to-Canvas handoff with inspector focus
As a user, I want clicking an Atlas card to open that hub's graph in the Canvas with its details shown so that I can explore it interactively.

**Acceptance Criteria:**
- [ ] `ActiveQuery` in `frontend/src/queryPresets.ts` gains `{ type: 'hub'; hubId: string; hubName: string; dimension: AtlasDimension }`; `DEFAULT_ACTIVE_QUERY` and existing preset/search variants are unchanged.
- [ ] `executeActiveQuery` handles the `hub` variant by calling `getFullHubSubgraph(hubId, dimension, filters, 100)` and returning the same result shape as the other query types, including elapsed time.
- [ ] `getActiveViewTitle` returns `Hub: {hubName}` for hub queries.
- [ ] `App` passes `onSelectHub` to `AtlasView`; it sets the active query to the clicked hub variant and sets `viewMode` to `'canvas'`.
- [ ] After the hub query resolves (via the existing query effect), the hub node id becomes `selectedNodeId` exactly once, with no render loop, so `InspectorDrawer` opens on that hub.
- [ ] If the hub has zero matching relationships, the Canvas still renders the hub node and the inspector still opens (node-only graph).
- [ ] Changing `QueryFilters` while the active query is a hub re-runs `getFullHubSubgraph` with the new filters instead of reverting to a preset.
- [ ] Switching to Atlas and back to Canvas without clicking a card leaves the current graph and selection unchanged.
- [ ] `frontend/src/__tests__/queryPresets.test.ts` adds hub-variant coverage for execution result shape and title, using the fixture and existing offline setup.
- [ ] Any new async effect has an active-flag/generation guard and a complete dependency array; lint reports no exhaustive-deps warnings.

### US-008: Atlas styling, dark mode, and smoke verification
As a user, I want the Atlas to stay polished and legible in both themes so that browsing is comfortable and trustworthy.

**Acceptance Criteria:**
- [ ] Responsive CSS for `.atlas-view`, `.atlas-toolbar`, `.atlas-dimension-tabs`, `.atlas-grid`, `.atlas-card`, `.atlas-card-thumbnail`, `.atlas-card-metrics`, and `.atlas-pagination` is added to `frontend/src/App.css` (or a dedicated `Atlas.css` imported by the view) and uses only existing `--theme-color-*`, `--theme-shadow-*`, and `--border-radius-*` tokens for chrome.
- [ ] Card thumbnail area keeps a fixed 16:10 aspect ratio with `overflow: hidden`, so snapshots resolving or page changes cause no layout shift.
- [ ] Hover, focus-visible, active, and disabled states are visually distinct in both light and dark Needle themes; focus is always visible and follows DOM order.
- [ ] Layout is single-column below 640 px, 2–3 columns at medium widths, and 4+ at large widths; the toolbar wraps without overlapping the grid.
- [ ] Skeleton and empty-state colors use theme tokens and remain visible in dark mode.
- [ ] `npm run smoke:preview` passes with the Atlas code included, confirming the static build still boots without console errors.
- [ ] The manual verification checklist below is executed and recorded in the story notes.

**Manual verification checklist (final story):**
1. Start `npm run dev` and wait for WASM hydration.
2. Switch to Atlas in the top navigation.
3. Browse all three dimensions; confirm pagination covers the full dataset and purple plasmid-borne edges are distinguishable.
4. Toggle Priority pathogens only and raise Minimum prevalence; confirm Atlas counts and thumbnails update.
5. Click a hub card (e.g. Klebsiella pneumoniae); confirm Canvas opens with the ego-network rendered and `InspectorDrawer` focused on that hub.
6. Change a filter while viewing the hub; confirm the hub graph re-queries.
7. Toggle light/dark theme; confirm card borders, text, metrics, and thumbnails stay legible.
8. Page through several Atlas pages and confirm no "Too many active WebGL contexts" warnings and no unbounded memory growth.

## Functional Requirements
- FR-1: The app must support two view modes, `canvas` and `atlas`, defaulting to `canvas`.
- FR-2: `QueryFilters` must apply identically to Canvas queries and Atlas directory/card/hub queries.
- FR-3: The Atlas must offer exactly three dimensions: Pathogen, DrugClass, Mechanism, each showing the total number of matching hubs.
- FR-4: The Atlas must support sorting by resistance-gene count (default), plasmid-borne count, and name A–Z.
- FR-5: The Atlas must support case-insensitive substring filtering of hub names.
- FR-6: The Atlas must paginate with a default page size of 12 and an optional page size of 24, rendering only the current page's cards.
- FR-7: Each hub summary must report distinct matching gene count, distinct plasmid-borne gene count, and plasmid share percentage using the active variant's prevalence fields.
- FR-8: Each card must render a static snapshot via `StaticPictureWrapper` with `disableWebGL: true`, no captions, and purple plasmid-borne `HARBORS` edges.
- FR-9: Card thumbnails must be bounded to at most 30 relationships plus the hub node.
- FR-10: Activating a card by click, Enter, or Space must invoke the handoff with that hub summary.
- FR-11: Handoff must switch to Canvas, load at most 100 relationships plus the hub node, select the hub, and open the inspector.
- FR-12: A hub graph must contain the hub node even when no relationship matches the filters.
- FR-13: Changing filters while a hub is active must re-query that hub rather than a preset.
- FR-14: Selecting a preset while in Atlas mode must switch to Canvas and apply the preset.
- FR-15: Every asynchronous Atlas query must guard against stale responses and post-unmount state updates.
- FR-16: The Atlas must show loading skeletons while querying and explicit empty states when no hubs or no relationships match.
- FR-17: A failing card query must not break the grid; the error must be shown on that card only.
- FR-18: Atlas chrome must respect Needle light/dark theme tokens.
- FR-19: Atlas cards and controls must be keyboard operable with visible focus and correct ARIA roles/labels.
- FR-20: All Atlas behavior must run locally against `@relate/relate-wasm`; no backend endpoints, network calls, or newly fetched data files.

## Non-Goals
- No ETL, dataset, or seed-schema changes; no new backend or API.
- No gene-level Atlas dimension; only Pathogen, DrugClass, and Mechanism hubs.
- No virtualized list beyond pagination; no eager rendering of the whole directory.
- No live interactive NVL inside cards; thumbnails are static snapshots only.
- No tile-size or column-count user preferences beyond the 12/24 page size.
- No shareable URLs/deep links for Atlas state.
- No changes to existing preset query results, default filters, default theme, or default landing view.
- No new visual-regression or browser-automation framework.
- No export/download of card images.

## Technical Considerations
- **One NVL instance per card is expensive.** `StaticPictureWrapper` creates and destroys an NVL per card; use `disableWebGL: true` (documented requirement for many pictures), keep the grid paginated, and avoid remounting cards by keeping `nodes`/`rels`/options references stable.
- **No ready callback.** `StaticPictureWrapper` returns `null` until the snapshot exists. Use a fixed-aspect container, card-level skeleton driven by the data query, and a stable background so there is no layout shift.
- **Reuse ranking semantics.** `expandNodeNeighborhood` already ranks Pathogen neighborhoods by active prevalence and DrugClass/Mechanism neighborhoods by pathogen count then prevalence. `getAtlasCardGraph`/`getFullHubSubgraph` should adapt and merge the always-present hub node rather than duplicate Cypher.
- **Plasmid predicates must stay centralized.** Use `isPlasmidBorne`/`activePrevalence` from `frontend/src/db/filters.ts` everywhere; never re-implement "plasmid pct > 0" or the strict-variant switch.
- **Avoid directory fan-out.** One aggregation query per dimension (plus one counts query) per state change; never query per hub for counts.
- **Fit into the existing query effect.** Modeling the focused hub as an `ActiveQuery` variant prevents the preset effect from overwriting the handoff and makes filter changes behave consistently.
- **Test environment split.** Keep global Vitest `node`; use per-file `// @vitest-environment jsdom` for component tests and stub `ResizeObserver`/`matchMedia`, which Needle relies on.
- **NDL API verification.** Confirm actual `Tabs`/`Select` prop shapes in the installed 5.5.5 typings before coding; build pagination from buttons rather than hunting for a pagination component.
- **Fixture size.** The fixture's few hubs mean pagination tests should pass `pageSize: 2`; if a scenario truly needs more hubs, extend the fixture minimally and keep existing test expectations valid.

## Success Metrics
- Pathogen, Drug Class, and Mechanism tabs each expose 100% of hubs under the current filters, with counts matching direct Cypher counts.
- First Atlas page (12 cards) renders without WebGL-context warnings and without uncaught errors.
- Clicking any card reaches Canvas with the hub selected and the inspector open in a single interaction; no manual fit or reload needed.
- Filter changes in Atlas update counts, metrics, and thumbnails without a full page reload.
- All four per-story gates pass on every story; final `smoke:preview` passes.
- No regression in existing Canvas tests, preset tests, or static smoke checks.

## Open Questions
- **Atlas state persistence:** Current default is that Atlas dimension/sort/page reset when leaving Atlas, because `AtlasView` unmounts. Keeping it mounted (hidden) would preserve state but keep snapshots alive; revisit only if users complain.
- **Thumbnail format:** Default `svg` for crispness; if `getSvgDataUrl` proves slow on the full seed, fall back to `png` without changing the card API.
- **Hub subgraph depth:** Default is `expandNodeNeighborhood` semantics (hub + up to 100 neighbors, no second hop). A future enhancement could include gene→drug-class links when a Pathogen hub is opened.
- **Page-size persistence:** Session-only for now; persisting in `localStorage` alongside `amr-theme` is a possible follow-up.
- **Background Canvas queries in Atlas mode:** The existing query effect still runs on filter changes while Atlas is visible. This keeps Canvas warm for instant switching; gate it if profiling shows it is wasteful.