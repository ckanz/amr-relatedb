# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- Run `npm run typecheck` and `npm run build` sequentially in `frontend/`; both use the same TypeScript project build-info files. Lint and tests can run independently.
- For Relate tests, call `resetRelateForTests()` and then `configureRelateInit(initRelateNode)` before each test. `resetDatabase()` creates a fresh in-memory DB without re-initializing the WASM module.
- Narrow a nullable envelope field to a successful result with `Omit<RelateEnvelope<Row>, 'error'> & { error: null }`; directly intersecting `error: string | null` with `error: null` collapses the result type to `never`.
- Relate accepts named indexes with `CREATE INDEX name FOR (n:Label) ON (n.id)` before ingestion; returning nodes and relationships through `runCypher` lets tests assert complete property maps, including absent null-valued properties.
- Transform Relate rows in two passes: recursively collect all wire entities, build the internal-ID-to-domain-ID node map, then resolve relationship endpoints. This handles nested/path values and relationships that appear before their nodes.
- Cypher labels cannot be parameterized. Keep labeled `MATCH` prefixes in a `Record<NodeLabel, string>` so query variants use only static, domain-approved labels while all user input and filter values remain parameters.
- Cache app-wide async work (seed fetch, hydration operation) in refs so React StrictMode's double effect run reuses one operation. Pair it with an `activeHydration` token so a superseded operation (engine reset, retry) can no longer write status/progress state.
- Keep canvas state in an app-level reducer-backed hook with domain-keyed `Map`s. Test the exported reducer in Vitest's Node environment to verify replace/merge/clear without a DOM, and only insert absent IDs during merge so existing nodes and their rendered positions remain stable.
- NVL's `InteractiveNvlWrapper` ref exposes `fit(nodeIds)`, `getScale()`, and `setZoom(value)`; use `getScale()` with a multiplier for zoom controls. Resolve double-clicked NVL nodes back through the domain-keyed node map to recover their `NodeLabel` for labeled expansion queries.
- Drive searches, presets, initial hubs, and filter re-runs through one app-level `ActiveQuery` effect that always replaces graph state; use an effect cleanup token to suppress stale results and a reducer for start/success/failure state so the React hooks lint rule accepts the asynchronous query lifecycle.
- Needle v5 `TextInput` accepts native keyboard handlers through `htmlAttributes`, not a top-level `onKeyDown`. Controlled `Select` values and `onChange` belong under `selectProps`; `ReadOnlyTag` only accepts categorical colors (`'1'`–`'8'`), so omit `color` for the default telemetry badge.
- For an inspector side panel, use a Needle `Drawer type="push"` as a flex sibling of the canvas; it avoids the overlay focus trap/portal, and its close button reports through `onExpandedChange(false)`. `ReadOnlyTag` accepts inline `style`, so use `backgroundColor`/`color` for domain label colors instead of the categorical `color` prop.
- Preserve a selected node through graph `replace` only when it still exists in the incoming data; this lets a drawer refresh on filter changes while dropping stale selections. Keep per-node UI limits (e.g., breakdown row limits) in a map keyed by node ID and derive the active value during render to avoid reset effects.
- For static-deployment smoke checks, resolve the entry script from `index.html`, find the hashed WASM filename inside that entry chunk, and resolve it against the entry URL so path-prefixed bases work. Drive `vite preview` through a dependency-free Node orchestrator that polls the base URL before running the checker and shuts the server down in a `finally` block.

---

## [2026-11-18] - FE-001
- Scaffolded `frontend/` with the current Vite React 19 TypeScript setup, required Relate/NVL/Needle dependencies, Vitest, and ESLint.
- Added all six package scripts, current project-reference TypeScript configs, a minimal React app, and frontend install/dev/test/build documentation in the root `README.md`.
- Files changed: `README.md`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.ts`, `frontend/tsconfig*.json`, `frontend/eslint.config.js`, `frontend/index.html`, `frontend/.gitignore`, and `frontend/src/*`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` all pass.
- **Learnings:**
  - create-vite 9.3.4 currently scaffolds TypeScript 7 and Oxlint. This story requires ESLint, whose current typescript-eslint peer range excludes TypeScript 7, so TypeScript is pinned to 5.9.3 without bypassing peer checks.
  - With TypeScript 5.9, `moduleResolution: "nodenext"` also requires `module: "nodenext"` in `tsconfig.node.json`.
  - The production build preserves `public/data/amr_seed.json` under `dist/data/`.
---

## [2026-11-19] - FE-002
- Configured Vite with a relative base and Relate exclusion from dependency optimization, configured Vitest's Node environment, added a Node WASM initializer and real-engine smoke test, and referenced the WASM URL from the app so production emits the asset.
- Files changed: `frontend/vite.config.ts`, `frontend/tsconfig.app.json`, `frontend/src/App.tsx`, `frontend/src/test/initRelateNode.ts`, and `frontend/src/db/__tests__/wasm.smoke.test.ts`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` all pass. The build lists `dist/index.html`, `dist/data/`, `dist/assets/index-B-211s29.js`, `dist/assets/index-yP8UipI2.css`, and `dist/assets/relate_bg-OqjMHsfI.wasm`.
- **Learnings:**
  - `createRequire(import.meta.url).resolve('@relate/relate-wasm/relate_bg.wasm')` resolves the exported WASM file without a hard-coded `node_modules` path.
  - Because the app TypeScript config restricts `types`, Node-only test helpers require `node` alongside `vite/client` in `tsconfig.app.json`.
  - A referenced static `relate_bg.wasm?url` import in `App.tsx` makes Vite emit the hashed WASM asset into `dist/assets/`.
---

## [2026-11-19] - FE-003
- Added the complete seed, metadata, query-filter, label/color, Relate wire/envelope, and app graph TypeScript contracts.
- Implemented pure active-prevalence, plasmid-borne, and filter predicate helpers with unit tests covering mode selection, missing values, priority filtering, and threshold boundaries.
- Files changed: `frontend/src/types/amr.ts`, `frontend/src/db/filters.ts`, `frontend/src/db/__tests__/filters.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (2 files, 8 tests), and `npm run build` all pass.
- **Learnings:**
  - `Omit<HarborsEdge, 'from' | 'to'>` gives the filter helpers a reusable prevalence-only input type without duplicating the 12-property schema.
  - Keeping Relate and graph properties as `Record<string, unknown>` preserves arbitrary engine values without using `any`; consumers must narrow values before use.
---

## [2026-11-19] - FE-004
- Implemented the injectable lazy Relate client singleton, serialized query queue, parameterized envelope handling, fresh-database reset, and WASM trap recovery with engine-reset subscriptions.
- Added real-WASM tests for successful and invalid queries, ordered concurrent execution, recovery after query errors, database reset without module re-initialization, and trap recovery with listener notification.
- Corrected `RelateQueryResult` to omit the nullable envelope error before narrowing it to `null`.
- Files changed: `frontend/src/db/relateClient.ts`, `frontend/src/db/__tests__/relateClient.test.ts`, `frontend/src/types/amr.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (3 files, 14 tests), and `npm run build` all pass.
- **Learnings:**
  - `db.execute` reports Cypher failures in the envelope while thrown `WebAssembly.RuntimeError` values must be classified with `isWasmTrap`; these failure paths need separate handling.
  - Chaining every operation off a rejection-swallowing queue tail preserves submission order and keeps later queries usable after failures.
  - `resetDatabase()` can reuse the initialized module by replacing the cached database with `new RelateDb()`; trap recovery instead clears the cache so the injected initializer runs on the next query.
---

## [2026-11-19] - FE-005
- Implemented seed fetching with explicit HTTP/JSON failure errors and fresh-database hydration using four `id` indexes, explicit-property `UNWIND`/`CREATE` statements, 500-row batches, event-loop yields, and row-weighted progress through 100.
- Added a lossless synthetic fixture covering the KPC-2 real prevalence values, strict-only and low-prevalence edges, a non-priority pathogen, multiple gene models, a null model type, and a gene without HARBORS edges.
- Added fixture tests for exact counts, every node/relationship property, null-value omission, model-list conversion, idempotent rehydration, and monotonic progress; added full public-seed tests comparing all database counts with `seed.metadata.counts` and logging hydration duration.
- Files changed: `frontend/src/db/seedLoader.ts`, `frontend/src/db/__tests__/fixtures/seed.fixture.json`, `frontend/src/db/__tests__/seedLoader.test.ts`, `frontend/src/db/__tests__/seedLoader.realSeed.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (5 files, 23 tests), and `npm run build` all pass.
- **Learnings:**
  - The named Neo4j-style index syntax `CREATE INDEX name FOR (n:Label) ON (n.id)` is accepted by Relate 1.1.0 and can be created immediately after a fresh database reset.
  - Null-valued keys in parameterized `CREATE` maps are absent from returned relationship properties, while parallel model-list properties retain empty strings in place of null model types as intended.
---

## [2026-11-19] - FE-006
- Implemented recursive Relate wire-row transformation into deduplicated domain-keyed `GraphData`, including nested list/path traversal, two-pass endpoint resolution, dangling-relationship removal, deterministic relationship IDs, and non-mutating graph merges that preserve existing entries.
- Added hand-written wire-result tests covering internal-to-domain endpoint mapping, independent row ordering, nested values, node and relationship deduplication, missing endpoints, and merge behavior.
- Files changed: `frontend/src/db/transform.ts`, `frontend/src/db/__tests__/transform.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (6 files, 28 tests), and `npm run build` all pass.
- **Learnings:**
  - Collecting wire nodes and relationships separately before constructing graph data makes endpoint mapping independent of row and property order.
  - A visited-object set allows recursive traversal to handle repeated references and cycles without changing first-seen deduplication semantics.
---

## [2026-11-19] - FE-007
- Implemented parameterized, filter-aware search, labeled neighborhood expansion, two-stage superbug-hub ranking and pathway queries, node details with directional neighbor and HARBORS counts, and sorted prevalence breakdowns with independent matching totals.
- Added real-WASM fixture tests covering case-insensitive search, priority and prevalence filters, strict-only and low-prevalence edges, truncation, expansion behavior, hub filtering, unfiltered totals, plasmid counts, complete prevalence values, sorting, limits, and duplicate-free graph results.
- Files changed: `frontend/src/db/queries.ts`, `frontend/src/db/__tests__/queries.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (7 files, 43 tests), and `npm run build` all pass.
- **Learnings:**
  - Relate supports `count(DISTINCT ...)`, grouped directional neighbor counts, list membership parameters, and ordering by the active-prevalence `CASE` expression used by these queries.
  - Ranking hub pathogen IDs before running a second filtered pathway query keeps the top-five ranking separate from the graph's 80-row cap; their elapsed timings are summed for telemetry.
  - Separate incoming and outgoing `GROUP BY type(r)` queries make unfiltered directional neighbor totals explicit and avoid relying on engine-specific relationship endpoint functions.
---

## [2026-11-19] - FE-008
- Implemented the app shell: browser Relate initializer configured from the statically imported hashed WASM URL, hydration on mount with a single cached seed fetch, loading/ready/error state, Needle progress overlay, danger Banner plus "Retry" FilledButton, engine-reset rehydration, `QueryFilters` state, and the viewport-filling top-bar/canvas flex layout under the `ndl-theme-light` class.
- Added focused shell placeholders that already receive `filters` for the later UI stories (`TopNavBar`, `GraphCanvas`, `InspectorDrawer`); their full interactions arrive in FE-009 through FE-012.
- Files changed: `frontend/src/main.tsx`, `frontend/src/App.tsx`, `frontend/src/App.css`, `frontend/src/index.css`, `frontend/src/components/LoadingOverlay.tsx`, `frontend/src/components/TopNavBar.tsx`, `frontend/src/components/GraphCanvas.tsx`, `frontend/src/components/InspectorDrawer.tsx`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (7 files, 43 tests), and `npm run build` all pass. The built entry chunk `dist/assets/index-Bn5hkrYX.js` contains `relate_bg-OqjMHsfI.wasm`, and `dist/` also contains `index.html` and `data/amr_seed.json`.
- Manual verification steps recorded for this UI story (no automated browser check; full smoke happens in FE-013):
  - Run `npm run dev`, open the app, and confirm the full-screen loading overlay appears with "Loading CARD data…" and a Needle progress bar.
  - Watch the overlay stage text advance through "Loading pathogens…", "Loading genes…", and the linking stages, with the percentage reaching 100 before the shell appears (expected total hydration time is a few seconds on a standard laptop).
  - Confirm the ready view fills the viewport with the top bar above the canvas region, the top bar says "Database ready", and the canvas placeholder occupies the remaining height.
  - Confirm the top bar shows the default filter summary (priority pathogens, perfect hits ≥ 0.25%).
  - In devtools, confirm `data/amr_seed.json` is fetched once, `relate_bg*.wasm` loads successfully, and the console shows no errors.
  - Temporarily make the seed URL unavailable (or use a malformed local seed) and confirm the error Banner appears with a working "Retry" button that restarts hydration and clears the error once the seed is available again.
  - Check the page's root element has the `ndl-theme-light` class and that Needle typography and colors use the light theme.
- **Learnings:**
  - Importing `@neo4j-ndl/base/lib/neo4j-ds-styles.css` in `main.tsx` before the app CSS gives every component access to the public `ndl-*` classes and theme variables; the root `ndl-theme-light` class supplies all `--theme-*` variables.
  - Under React StrictMode, caching the seed promise and hydration promise in refs prevents duplicate fetches or concurrent hydrations, while an `activeHydration` token prevents a superseded operation (engine reset or retry) from overwriting the newer status or progress.
  - Clearing the hydration promise ref in the `onEngineReset` callback allows a new hydration to start immediately, and the serialized Relate queue ensures the doomed operation finishes before the new `resetDatabase()` call runs.
  - Needle v5's `ProgressBar` takes `heading`, `value`, and `size`, and the FilledButton accepts a plain `onClick`, so the shell needs no low-level DOM styling for the core loading and error affordances.
---

## [2026-11-19] - FE-009
- Added an app-owned `useGraphState` hook backed by domain-keyed node and relationship `Map`s, with replace, non-destructive merge, clear, and selection state. Added Node-only reducer tests covering replace, merge, clear, and selection.
- Replaced the canvas placeholder with a full-height NVL `InteractiveNvlWrapper`, domain-ID node and relationship mappings, label colors and captions, canvas/WebGL switching at 400 nodes, and disabled NVL telemetry.
- Added active-filter plasmid-borne HARBORS styling, lighter/smaller non-priority pathogens, a floating legend covering all labels and both distinctions, initial `getSuperbugHubs` loading on every ready cycle, and visible initialization/query error feedback.
- Files changed: `frontend/src/hooks/useGraphState.ts`, `frontend/src/hooks/__tests__/useGraphState.test.ts`, `frontend/src/components/GraphCanvas.tsx`, `frontend/src/App.tsx`, `frontend/src/App.css`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (8 files, 47 tests), and `npm run build` all pass. Production output includes the NVL wrapper and worker, hashed JS/CSS, and the hashed Relate WASM asset.
- Manual verification steps recorded for this UI story (no automated browser check; full smoke happens in FE-013):
  - Run `npm run dev`, allow hydration to finish, and confirm that the ESKAPE hub graph appears automatically rather than an empty canvas, with named nodes and directional relationships.
  - Confirm the canvas occupies all remaining viewport height, survives a window resize, and shows no initialization errors or console errors.
  - Compare the floating legend with the graph: Pathogen is red, ResistanceGene orange, DrugClass blue, and Mechanism teal; nodes use their domain names as captions under the default canvas renderer.
  - Find plasmid-borne edges and confirm they are thicker purple relationships captioned `HARBORS (plasmid)`, while other HARBORS edges are narrower and gray, as explained by the legend.
  - Temporarily use non-priority filters (or verify again when FE-011 enables that control) and confirm non-priority pathogens are lighter red and smaller than priority pathogens.
  - Once later expansion/search controls can produce more than 400 nodes, confirm the visualization switches to WebGL; at or below 400 nodes it uses the canvas renderer.
- **Learnings:**
  - NVL 2.1 exposes `Node.size` and `Relationship.color`/`width`, so plasmid and non-priority distinctions need no unsupported custom styling or package changes.
  - `nvlOptions.renderer` accepts `canvas`/`webgl` and `disableTelemetry` is supported directly; memoizing NVL element arrays and options avoids unnecessary wrapper updates.
  - Converting graph relationship properties into the full prevalence contract before calling `isPlasmidBorne` preserves missing-value semantics without weakening the shared types.
---

## [2026-11-19] - FE-010
- Added NVL node selection and canvas deselection, filter-aware double-click neighborhood expansion through non-destructive graph merges, and stale-result suppression when the canvas is cleared while an expansion is pending.
- Added a dismissible Needle info Banner for truncated expansions and danger Banner for expansion/initialization query failures, with all asynchronous expansion rejections handled.
- Added floating Needle Fit, Zoom in, Zoom out, and Clear canvas controls using the installed NVL `fit`, `getScale`, and `setZoom` methods, plus responsive control/notice styling.
- Files changed: `frontend/src/components/GraphCanvas.tsx`, `frontend/src/App.css`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (8 files, 47 tests), and `npm run build` all pass.
- Manual verification steps recorded for this UI story (no automated browser check; full smoke happens in FE-013):
  - Run `npm run dev`, wait for hydration and hubs, click a node, and confirm it becomes the graph state's selected node; click empty canvas and confirm selection clears (the visible drawer arrives in FE-012).
  - Double-click a resistance gene and pathogen and confirm their permitted neighbors merge into the existing graph without replacing or moving existing nodes; verify HARBORS results change with the active priority/prevalence/strict-variant filters while drug-class and mechanism links remain unfiltered.
  - Double-click a node with more than 50 filtered relationships and confirm an info Banner says more neighbors exist and only the first 50 relationships were added; dismiss it with its close button.
  - Use Fit to frame all current nodes, Zoom in and Zoom out to change the viewport scale, and Clear canvas to remove every node/relationship and any selection. Confirm Fit and Clear are disabled on an empty canvas.
  - Start an expansion and immediately clear the canvas; confirm the late query result does not repopulate the cleared graph.
  - Simulate or force an expansion query failure and confirm a dismissible danger Banner displays the error and the browser console has no unhandled promise rejection.
- **Learnings:**
  - `mouseEventCallbacks.onNodeDoubleClick` receives an NVL `Node`, which has no domain label; looking it up in `graphState.nodes` preserves the labeled, indexed expansion path.
  - Needle v5 includes both dismissible `Banner` and toast APIs; local banners avoid global toaster setup while providing visible truncation and error feedback.
  - A canvas generation counter suppresses only expansions submitted before Clear, while allowing concurrent expansions in the same generation to merge normally.
---

## [2026-11-19] - FE-011
- Implemented the Needle top navigation bar with controlled search (350 ms debounce for terms of at least two characters plus immediate Enter submission), three constants-driven preset chips, priority/prevalence/strict-variant filter controls, hydration-disabled states, persistent light/dark theme switching, one-decimal query telemetry, and inline empty-result/error banners.
- Centralized initial hubs, searches, presets, and filter re-runs in an app-level active-query lifecycle. Every such query replaces the canvas with current filters, expansions still merge, stale async results are ignored, and expansion timings also update the telemetry badge.
- Moved initial hub execution out of `GraphCanvas` into the shared active-query flow to prevent duplicate hub requests and ensure filters re-run the last search or preset rather than always restoring hubs.
- Added Node tests verifying the default hub query, preset constants, search routing, and exact filter/argument forwarding for every preset.
- Files changed: `frontend/src/App.tsx`, `frontend/src/App.css`, `frontend/src/components/TopNavBar.tsx`, `frontend/src/components/GraphCanvas.tsx`, `frontend/src/queryPresets.ts`, `frontend/src/__tests__/queryPresets.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (9 files, 51 tests), and `npm run build` all pass. Production output includes `dist/assets/relate_bg-OqjMHsfI.wasm`, `dist/data/amr_seed.json`, and the hashed application bundles.
- Manual verification steps recorded for this UI story (no automated browser check; full smoke happens in FE-013):
  - Run `npm run dev`, wait for hydration, and confirm the ESKAPE hubs load once with all search, preset, and filter controls disabled until the database is ready.
  - Type at least two characters into search and pause for 350 ms; confirm results replace the canvas. Press Enter for another term and confirm it runs immediately without a second debounced query. Expansion should continue to merge rather than replace.
  - Click ESKAPE Hubs, Carbapenem Resistance, and Efflux Pumps; confirm each selected chip runs its defined query with the current filters and replaces the canvas, including the mechanism-neighborhood preset.
  - Expand a node, then toggle Priority pathogens only, change Min prevalence among 0% (all), 0.25%, 1%, and 5%, and toggle Include strict variants. Confirm each change re-runs the last search or preset and discards prior expansions; disabling priority should reveal non-priority species when the active query matches them.
  - Choose a restrictive filter combination with no matches and confirm the inline "No results with current filters" message appears while the canvas is empty.
  - Toggle Dark theme, confirm the root switches between `ndl-theme-light` and `ndl-theme-dark`, reload, and confirm the `amr-theme` localStorage value restores the selected theme.
  - Run searches, presets, filter changes, and double-click expansions; confirm the telemetry badge updates to the latest elapsed milliseconds with exactly one decimal place.
  - Force a query failure and confirm the dismissible danger Banner shows the error with no unhandled promise rejection; confirm normal queries show no console errors.
- **Learnings:**
  - Giving every preset a static discriminated ID in one module keeps active-query selection, rendering, filter re-runs, and execution in sync while ensuring even the expansion-based Efflux Pumps preset uses replace semantics at the app layer.
  - An effect-local active flag prevents late search/filter results from replacing newer canvas state; moving the initial hubs into this lifecycle also makes engine-reset readiness automatically restore the active view.
  - React hooks lint accepts reducer dispatches for the effect's query lifecycle where direct synchronous `setState` calls are rejected; the reducer also makes stale cleanup independent of `isQuerying` finalization.
---

## [2026-11-19] - FE-012
- Replaced the drawer placeholder with a complete Needle push drawer that opens from the selected canvas node, closes from its close button or a canvas click, and survives filter changes while the selected node remains in the active result.
- Added a colored label badge, display name, priority-pathogen badge, and plasmid-borne resistance badge; a properties table with one row per gene model and CARD ARO links; readable unfiltered neighbor sentences; filtered "matching" counts; and a plasmid-borne sentence.
- Added the prevalence breakdown table for resistance genes and pathogens with the active-mode distribution columns, hover/expand access to the other mode, missing values as em dashes, per-node row limits, and a "Show all (N)" reload.
- Added an Expand Neighbors action that merges the same neighborhood query as canvas double-click and updates telemetry, plus node-scoped expansion error feedback.
- Added pure inspector helper functions and Node unit tests for percent formatting, ARO links, model-list conversion, neighbor sentences, distribution mode selection, and property labels.
- Updated the graph-state reducer so a replace keeps the selection only when the selected node is still present, which lets the inspector refresh on filter changes instead of closing immediately.
- Files changed: `frontend/src/components/InspectorDrawer.tsx`, `frontend/src/components/inspectorHelpers.ts`, `frontend/src/components/__tests__/inspectorHelpers.test.ts`, `frontend/src/hooks/useGraphState.ts`, `frontend/src/hooks/__tests__/useGraphState.test.ts`, `frontend/src/App.tsx`, `frontend/src/App.css`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (10 files, 58 tests), and `npm run build` all pass. Production output still includes the hashed Relate WASM asset, seed JSON, and application bundles.
- Manual verification steps recorded for this UI story (no automated browser check; full smoke happens in FE-013):
  - Run `npm run dev`, wait for hydration, and click a resistance gene. Confirm the right-side inspector drawer opens with an orange "ResistanceGene" badge, the gene name, and the properties table.
  - Confirm the properties table lists every stored property, each model appears as its own ID/name/type row, and the ARO accession opens `https://card.mcmaster.ca/aro/<digits>` in a new tab.
  - Confirm the connections section says "Confers resistance to N drug classes", "Uses N mechanisms", and "Found in N pathogens", plus "Matching current filters: M of N".
  - Select KPC-2 with the default perfect-mode filters and confirm the "Mobile resistance (plasmid-borne)" badge and "Plasmid-borne in P of M matching pathogens" sentence appear; use a gene with no plasmid hits and confirm the badge disappears.
  - Confirm the prevalence table shows Perfect/Strict percentages and sources, active-mode Chromosome/Plasmid/WGS/Genomic Island values, em dashes for missing values, and a priority marker. Hover a distribution cell and expand a row to see the other mode's four values.
  - Select a pathogen and confirm the priorities badge, neighbor sentences, and breakdown table use resistance-gene counterparts. Select a drug class or mechanism and confirm no breakdown table is shown.
  - With a node selected, toggle Priority pathogens only, Min prevalence, and Include strict variants. Confirm the drawer stays open when the node remains in the new result, the counts and breakdown refresh, and the drawer closes if the node is no longer present.
  - Find a node with more than 25 matching HARBORS rows, confirm only the first 25 appear with "Show all (N)", click it, and confirm all rows load. Toggle the mode and confirm the rows re-sort and the distribution columns switch mode.
  - Click "Expand Neighbors" and confirm new neighbors merge into the existing graph without moving existing nodes and the telemetry badge updates. Confirm a forced expansion error shows a dismissible banner and no unhandled promise rejection.
  - Close the drawer with its X button and by clicking the empty canvas; confirm both clear the selection and hide the drawer. Confirm no console errors.
- **Learnings:**
  - Needle v5 `Drawer` with `type="push"` is a normal flex sibling with no focus trap or portal, so it overlays no canvas interactions and still closes through `onExpandedChange(false)` from its close button.
  - `ReadOnlyTag` accepts arbitrary inline style; set `backgroundColor`/`color` directly for domain label colors because the `color` prop only accepts categorical `'1'`–`'8'` tokens.
  - Preserve a selection through `replace` only when the selected node remains in the incoming data, which supports live inspector refreshes on filter changes without keeping stale selections.
  - Keep the breakdown limit in a map keyed by node ID and derive the active limit during render; this avoids a reset effect and lets "Show all" refetch without an extra request for each new selection.

---

## [2026-11-19] - FE-013
- Added a dependency-free static smoke checker that accepts base URLs with path prefixes, discovers the built JavaScript entry from `index.html`, locates the hashed Relate WASM asset in the entry chunk (with chunk/HTML fallback scanning), verifies the WASM status and `application/wasm` content type, and validates the seed's top-level keys and collection lengths against `metadata.counts`.
- Added a Node preview orchestrator that starts `vite preview` on a fixed loopback port, polls until the server is ready, runs the smoke checker, and always shuts the server down. Wired it to `npm run smoke:preview` after the production build.
- Added `frontend/README.md` with the static smoke instructions and the complete manual production smoke checklist, including recording hydration time.
- Files changed: `frontend/scripts/smoke-static.mjs`, `frontend/scripts/smoke-preview.mjs`, `frontend/package.json`, `frontend/README.md`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (10 files, 58 tests), `npm run build`, and `npm run smoke:preview` all pass. The production build serves the entry, `relate_bg-OqjMHsfI.wasm` with `application/wasm`, and the full seed with all collection counts matching `metadata.counts`.
- Also verified the checker against a sub-path deployment (`http://127.0.0.1:4174/amr-graph-explorer/`) and confirmed it exits non-zero with a clear message for an unreachable base URL.
- **Learnings:**
  - With Vite's relative base, the hashed WASM filename is embedded as a bare file name in the entry chunk; resolving it against the entry script URL naturally yields `<base>/assets/<wasm>` for both root and sub-path deployments.
  - The preview orchestrator should check `server.exitCode` while polling so a failed port bind or early exit reports the server output instead of waiting for a timeout.
---

## [2026-11-19] - Epic 2 review follow-ups (manual, not a Ralph story)
- Superbug hubs: the 80-row pathway budget is now split across the 5 ranked pathogens (one query per hub, ranked by active prevalence). Previously the first hub filled all 80 rows, so only 1–2 pathogens were shown.
- Capped results are now ranked instead of arbitrary: search orders pathways by active prevalence (within a 2,000-match ranking pool); pathogen/gene expansions return drug-class/mechanism links first, then HARBORS neighbors by active prevalence.
- DrugClass/Mechanism expansions (including the Efflux Pumps preset) now show only genes that have at least one HARBORS edge passing the filters, ranked by matching-pathogen count and top prevalence. This deliberately extends the PRD rule "CONFERS_RESISTANCE_TO/USES_MECHANISM are never filtered": the links themselves are not filtered, but genes with no qualifying pathogen are hidden, so filter changes now affect these views.
- Expansion logic is shared via `src/hooks/useNodeExpansion.ts`, so the drawer's "Expand Neighbors" shows the truncation banner and respects the clear-canvas guard like double-click. The drawer keeps showing the previous details while it refreshes on filter changes.
- Removed non-standard `GROUP BY` from the neighbor counts; `harborsCount` takes an explicit scope (fixes latent invalid Cypher). Renamed "ESKAPE" wording to "Superbug Hubs"/"Priority Pathogen Explorer" (the 9 priority pathogens are not all ESKAPE). Updated the README smoke checklist.
- **Learnings:**
  - In Relate, an `ORDER BY` before `LIMIT` disables early termination: the full pathway scan costs ~250 ms with `priorityOnly = false` and sorting 25k rows adds ~400 ms. Bound ranking with `WITH ... LIMIT <pool>` before `ORDER BY`.
  - Strict-variant hits are a strict superset of perfect hits in the real seed (every edge has `strictVariantPct`, never lower than `perfectPct`), so "0% + strict" maximizes matching counts. Capped canvas results do not necessarily grow, though.
---

## [2026-11-19] - OPS-001
- Added `.github/workflows/ci.yml` with independent ETL and frontend jobs for pushes to `main`, all pull requests, and manual dispatch. Both jobs use least-privilege read permissions, major-version action pins, and dependency caching; the frontend job runs from `frontend/` and needs no CARD or raw-data access.
- Files changed: `.github/workflows/ci.yml` and `.ralph-tui/progress.md`.
- Verified `pip install -r etl/requirements-dev.txt`, `python -m py_compile etl/*.py`, `pytest etl/ -q` (69 passed), and `npm ci`; verified `npm run typecheck`, `npm run lint`, `npm run test` (10 files, 64 tests), `npm run build`, and `npm run smoke:preview` from `frontend/`.
- Workflow validator: `go run github.com/rhysd/actionlint/cmd/actionlint@latest .github/workflows/ci.yml` passed (actionlint v1.7.12).
- **Learnings:**
  - The local host exposes Python as `python3` only; a temporary shell `python()` alias to `python3` was used to execute the workflow's exact `python -m py_compile etl/*.py` command. `actions/setup-python` provides `python` in CI.
  - `npm run smoke:preview` passed against the production build; an existing Vite preview already occupied port 4173, so Vite logged a port-in-use message before the orchestrator successfully checked that server.
---
