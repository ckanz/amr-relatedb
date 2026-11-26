# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*

- Keep query/directory primitives in `frontend/src/db` and generic guards in `frontend/src/utils`; preserve deterministic name-then-ID tie-breaks and keep UI-only filters such as `maxNodes` out of Cypher parameters.
- Use `useAsyncResource(query, dependencies, { disabled })` for ordinary stale-safe async loads; keep keyed/page-clamped flows local, and memoize filter objects when query identity should follow primitive filter values.
- Keep NVL layout derivation in `useGraphLayout` with memoized options and cluster callbacks; reuse a frozen empty options object so unrelated graph replacements do not change layout option identity.
- Keep inspector async state and per-node breakdown limits in `useInspectorData`; retain same-node details on refresh to avoid flashes and use effect cleanup to ignore stale responses. Keep tables and header badges as presentation-only components under `components/inspector`.
- Keep Atlas request keys, debounced filters, counts, and keyed page state in `useAtlasDirectory`; keep toolbar, directory states/cards, and pagination presentational under `components/atlas`. Use the server-returned page for display without writing it back into requested-page state, avoiding a second query after clamping.
- Keep `App.tsx` limited to composition: `useHydration` owns seed/hydration operation identity and reset handling, `useQueryRunner` owns active-query state plus view/layout transitions, and `usePersistentTheme` owns storage fallback behavior. Keep workspace headings and fatal hydration overlays presentational.
- Route standalone and widget styling through `styles/index.css`; keep shared interaction primitives first and responsive overrides last, and use the static style-entry test to ensure newly added feature stylesheets cannot be omitted.
- Keep public API JSDoc adjacent to exported declarations and enforce it with `publicDocumentation.test.ts`; document overload signatures rather than their implementation, and reserve reasoned `doc:allow-trivial -- ...` markers for exports such as type-only compatibility re-exports.
- Test App shell transitions with the real composition hooks and overlays while mocking WASM, seed/query boundaries, and heavy child components; use deferred retry operations when the intermediate loading state must be observable.
- Keep informational async results on `role="status"`/polite live regions and reserve assertive `role="alert"` for failures; expose persistent selection with `aria-pressed`/`aria-selected`, not styling alone. Add row-specific `aria-label`s when a repeated table action would otherwise have the same name.
- NDL Drawer passes inline `position` and `min-width` that beat ordinary responsive CSS. At the mobile breakpoint, use the shared responsive override with `position: absolute !important`, `min-width: 0 !important`, full-width sizing, and hide the resize handle. Use `overflow: clip` on a non-scrolling NDL tablist; its scroll handler can otherwise shift the first tab out of view. Hide the graph legend when the graph is empty so the empty-state copy remains readable.

---

## 2026-11-26 - US-001
- Consolidated Cypher filter mapping, case-insensitive name/ID sorting, and the non-array object record guard into shared modules; updated query, Atlas, Browse, transform, and MCP widget consumers without changing behavior.
- Added focused Vitest coverage for query parameter selection, comparator behavior, and record guard edge cases.
- Files changed: `frontend/src/db/queryParams.ts`, `frontend/src/db/sorting.ts`, `frontend/src/utils/typeGuards.ts`, their three new test files, `frontend/src/db/queries.ts`, `frontend/src/db/atlasQueries.ts`, `frontend/src/db/browseQueries.ts`, `frontend/src/db/transform.ts`, `frontend/src/mcp-widget.tsx`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - The shared query mapper must deliberately omit `maxNodes`; query-specific IDs, terms, and limits are added by each caller.
  - Name sorting intentionally returns equality for case-only differences so callers can apply the lexicographic ID tie-break; preserving the original comparison logic avoids locale-dependent ordering changes.
  - The generic record guard accepts any non-null, non-array object; widget-specific graph and filter validation remains in `mcp-widget.tsx`.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (31 test files, 211 tests).
---

## 2026-11-26 - US-002
- Added the generic stale-response-safe `useAsyncResource` hook with loading/success/error/idle state, dependency invalidation, unmount cleanup, and disabled mode; migrated EntityBrowserPanel, PathwayFinderPanel, and AtlasCard while retaining AtlasView's keyed pagination/count state.
- Added shared deferred, graph-state, expansion, default-filter, and render-with-props test utilities; replaced duplicated fixtures in component, hook, and widget tests. Added five focused async-hook tests covering success, error, stale resolution, cleanup, and disabled behavior.
- Files changed: `frontend/src/hooks/useAsyncResource.ts`, `frontend/src/hooks/__tests__/useAsyncResource.test.ts`, `frontend/src/test/componentTestUtils.tsx`, `frontend/src/components/EntityBrowserPanel.tsx`, `frontend/src/components/PathwayFinderPanel.tsx`, `frontend/src/components/AtlasCard.tsx`, `frontend/src/components/AtlasView.tsx`, the Browse/Pathway/Atlas/Sidebar/GraphCanvas/Inspector component tests, `frontend/src/hooks/__tests__/useNodeExpansion.test.ts`, `frontend/src/mcp/__tests__/mcpWidget.test.tsx`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - Keeping the latest inline query in a ref updated by an effect lets callers declare explicit invalidation dependencies without re-querying on every render; the generation cleanup invalidates both stale dependency responses and unmounted work.
  - AtlasCard can use the generic hook because its existing memoized primitive-filter query object preserves per-card query identity. AtlasView remains separate because response keys and server-clamped pages are part of its state contract.
  - Shared graph/expansion fakes accept overrides for selected nodes and other test-specific state; `renderWithProps` retains the exact props object needed by rerender and callback assertions.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (32 test files, 216 tests).
---

## 2026-11-26 - US-003
- Split GraphCanvas into focused legend, hierarchical guardrail, toolbar, and notice components; moved effective layout, gene-family clustering, layout options, renderer selection, and memoized NVL options into `useGraphLayout`.
- Preserved the existing GraphCanvas API and hierarchical-limit export while reducing the composition component to 163 lines. Added direct tests for mouse callback wiring, selected-node mapping, fit/zoom/clear controls, disabled states, rendering-error reset, large-graph WebGL mode, and context-loss fallback.
- Files changed: `frontend/src/components/GraphCanvas.tsx`, `frontend/src/components/graph/GraphLegend.tsx`, `frontend/src/components/graph/HierarchicalLimitNotice.tsx`, `frontend/src/components/graph/GraphControls.tsx`, `frontend/src/components/graph/GraphNotices.tsx`, `frontend/src/hooks/useGraphLayout.ts`, `frontend/src/graph/layoutConstants.ts`, `frontend/src/components/__tests__/GraphCanvas.layout.test.tsx`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - The hierarchical notice resets through its existing `layout:nodeCount` key, so moving the notice behind `GraphNotices` must retain both conditional rendering and that key.
  - NVL's `onWebGLContextLost` callback requires a `WebGLContextEvent` argument in direct tests, unlike `onLayoutDone`.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (32 test files, 223 tests).
---

## 2026-11-26 - US-004
- Extracted the inspector properties table, prevalence breakdown table, and header/badges into presentation components; moved loading, stale-response protection, refresh-without-flash state, errors, and per-node breakdown limits into `useInspectorData`.
- Reduced `InspectorDrawer.tsx` from 566 to 230 lines while retaining its injected `loaders` contract, drawer behavior, tabs, actions, states, and CSS class names. Added tests for properties, priority/plasmid badges, prevalence rows and mode expansion, tab switching, empty breakdowns, and neighbor expansion; the original loader tests remain behaviorally unchanged.
- Files changed: `frontend/src/components/InspectorDrawer.tsx`, `frontend/src/components/inspector/PropertiesTable.tsx`, `frontend/src/components/inspector/BreakdownTable.tsx`, `frontend/src/components/inspector/InspectorHeader.tsx`, `frontend/src/hooks/useInspectorData.ts`, `frontend/src/components/__tests__/InspectorDrawer.test.tsx`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - The inspector reducer's same-node `start` branch is the refresh-without-flash mechanism; moving it must not clear existing details, while selecting a different node still clears them.
  - NDL's Prevalence tab accessible name includes its count badge, so tests should match `/Prevalence/` rather than an exact string. Breakdown fixtures should avoid values that duplicate column headers when using text queries.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (32 test files, 228 tests).
---

## 2026-11-26 - US-005
- Split Atlas toolbar controls, directory loading/error/empty/card states, and pagination/footer into presentation components; moved directory/count requests, request keys, stale-response handling, debounced quick filters, and keyed page state into `useAtlasDirectory`.
- Reduced `AtlasView.tsx` from 402 to 100 lines while preserving dimension badges, sort/page-size controls, page reset and server clamping, skeletons, and card selection. Kept all 13 existing AtlasView integration tests and added four focused hook tests for stale directory/count responses, clamping, option-driven page reset, and failures.
- Files changed: `frontend/src/components/AtlasView.tsx`, `frontend/src/components/atlas/AtlasToolbar.tsx`, `frontend/src/components/atlas/AtlasDirectoryGrid.tsx`, `frontend/src/components/atlas/AtlasPagination.tsx`, `frontend/src/hooks/useAtlasDirectory.ts`, `frontend/src/hooks/__tests__/useAtlasDirectory.test.ts`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - The directory response's clamped page is display state only; leaving the keyed requested-page state unchanged prevents an effect loop or duplicate query and preserves the existing pagination contract.
  - `queryFilters` identity follows all primitive filter values, including `maxNodes`, while directory/count request keys intentionally omit it; moving both memoization and keys together preserves reload and card-filter behavior.
  - The extracted grid owns preparing, loading, error, empty, and populated states, while the footer remains rendered independently in every state.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (33 test files, 232 tests).
---

## 2026-11-26 - US-006
- Reduced `App.tsx` to 123 lines of composition by extracting seed loading/hydration/reset handling, active-query execution and UI state, view/layout transitions, hub selection, pathway summaries, elapsed timing, and theme persistence into focused hooks.
- Moved the workspace heading and hydration error overlay into presentation components while preserving existing child component props, default landing behavior, query reruns, layout pinning, Atlas/Canvas switching, sidebar wiring, and MCP widget compatibility.
- Added 11 hook tests covering hydration success/progress/error/retry and stale resets, query success/failure/reruns, pathway state, hub selection, layout pinning, elapsed updates, and theme loading/persistence/storage failures.
- Files changed: `frontend/src/App.tsx`, `frontend/src/hooks/useHydration.ts`, `frontend/src/hooks/useQueryRunner.ts`, `frontend/src/hooks/usePersistentTheme.ts`, `frontend/src/components/WorkspaceHeading.tsx`, `frontend/src/components/HydrationErrorOverlay.tsx`, three new hook test files under `frontend/src/hooks/__tests__`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - Hydration reset safety depends on both the active operation token and the mounted guard; retaining the cached seed promise also preserves retry behavior without refetching after hydration failures.
  - The query effect should depend on stable graph-state callbacks rather than the whole graph-state API object, while pathway summaries still derive from the latest node map on render.
  - View mode and layout pinning belong with active-query transitions because pathway, browse-hub, and Atlas hub selection all update those states together.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (36 test files, 243 tests).
---

## 2026-11-26 - US-007
- Replaced the monolithic `App.css` with shared, shell/top-nav, sidebar/browse/pathway, Atlas, canvas/graph, loading/overlay, inspector, and responsive stylesheets behind an explicitly ordered `styles/index.css` entry. Updated both the standalone app and MCP widget to use that entry.
- Consolidated repeated focus and disabled rules, removed the redundant disabled-hover Atlas card selector, retained Needle theme tokens, and preserved every original declaration and responsive breakpoint. Added a static style-entry test that checks ordered feature imports, removal of `App.css`, and shared standalone/widget imports.
- Files changed: `frontend/src/App.tsx`, `frontend/src/mcp-widget.tsx`, deleted `frontend/src/App.css`, added `frontend/src/styles/index.css`, `shared.css`, `shell.css`, `sidebar.css`, `atlas.css`, `canvas.css`, `overlays.css`, `inspector.css`, `responsive.css`, and `styleEntry.test.ts`, plus `.ralph-tui/progress.md`.
- **Learnings:**
  - Keeping responsive overrides in the final aggregator import preserves the original breakpoint order while feature files own the base rules; shared selectors avoid duplicating interaction states during the split.
  - A PostCSS declaration comparison against the original stylesheet is a useful one-time equivalence check when moving large CSS blocks; the only intentional semantic difference here was removing `.atlas-card:disabled:hover`.
  - Verification: `npm run typecheck`, `npm run lint`, `npm test` (37 test files, 245 tests), `npm run build`, and `npm run build:mcp` all pass. The MCP guard confirms one self-contained 3,880,532-byte HTML widget.
---

## 2026-11-26 - US-008
- Added concise JSDoc across the requested database, hook, graph, inspector-helper, query-preset, hydration-timing, and inspector-type exports, with reasoned allowances for the two type-only compatibility re-export statements.
- Documented recursive Cypher row normalization and identity/deduplication, request-generation and keyed-response guards, stable NVL layout/cluster identities, inspector refresh-without-flash and selection gating, Atlas page clamping, and MCP host-boundary validation.
- Added a recursive TypeScript-AST documentation guard covering all 26 target modules; it recognizes JSDoc on declarations and overload signatures plus explicit `doc:allow-trivial -- reason` markers. No executable application behavior changed.
- Files changed: all non-test modules directly under `frontend/src/db`, `frontend/src/hooks`, and `frontend/src/graph`; `frontend/src/components/inspectorHelpers.ts`, `frontend/src/queryPresets.ts`, `frontend/src/hydrationTiming.ts`, `frontend/src/types/inspector.ts`, `frontend/src/mcp-widget.tsx`, new `frontend/src/publicDocumentation.test.ts`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - TypeScript attaches JSDoc for an exported constant to its `VariableStatement`; an AST guard should check that statement, while an overloaded function implementation can rely on its documented overload signatures.
  - Recursive `readdirSync` needs an explicit `encoding: 'utf8'` for its entries to type as strings rather than `string | Buffer`.
  - Useful internals comments should capture contracts not visible from the next line: first-wins entity snapshots, relationship identity collapsing parallel edges, response/page keys, and why same-node inspector state survives refreshes.
  - Verification: the documentation guard passes all 26 target modules; `npm run typecheck`, `npm run lint`, and `npm test` pass (38 test files, 271 tests).
---

## 2026-11-26 - US-009
- Added App integration tests with mocked WASM and database/query boundaries for disabled loading, progress, ready/query startup, hydration failure/retry, and query-error dismissal. Added LoadingOverlay stage/percentage/clamping tests and HydrationErrorOverlay error/retry coverage.
- Retained all existing hook and InspectorDrawer coverage, and extended GraphCanvas interaction tests with expansion-error and truncation-notice dismissal. New tests reuse the shared deferred/filter utilities and introduce no duplicate graph or expansion fakes.
- Files changed: `frontend/src/__tests__/App.test.tsx`, `frontend/src/components/__tests__/LoadingOverlay.test.tsx`, `frontend/src/components/__tests__/GraphCanvas.layout.test.tsx`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - App shell tests can exercise the real hydration/query/graph composition without WASM by mocking module boundaries and heavy children while leaving the loading/error overlays real.
  - A retry whose mocked hydration resolves immediately can finish before Testing Library's click promise returns; a deferred second operation is necessary to assert the intermediate loading overlay.
  - Needle ProgressBar exposes its rounded value through `aria-valuenow`, while LoadingOverlay separately presents the clamped value with one decimal place.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (40 test files, 280 tests).
---
## 2026-11-26 - US-010
- Audited the built standalone app and MCP widget in headless Chromium at desktop and 320 px in light/dark themes. Fixed only consistency/accessibility issues: the mobile inspector no longer consumes the canvas width or overflows (inline NDL sizing is overridden, the resize handle is hidden on mobile), the top view switcher no longer scrolls “Canvas” partly out of view, and the empty-state legend no longer covers guidance.
- Accessibility/copy fixes: search name now matches its visible prompt; preset selection exposes `aria-pressed`; inspector badges use Needle `GraphLabel` contrast; breakdown toggles include the counterpart name; prevalence resets to Overview when a new selection has no breakdown; external ARO links announce “opens in new tab”; informational results announce via `role="status"`; duplicate hydration alerts were removed; counts pluralize correctly; Atlas empty pagination says “No pages”; inspector errors use the shared “Unable to load…” copy; the MCP empty copy is host-appropriate.
- Files changed: `frontend/src/components/{EntityBrowserPanel,ExplorerSidebar,GraphCanvas,HydrationErrorOverlay,InspectorDrawer,PathwayFinderPanel,TopNavBar,WorkspaceHeading}.tsx`, `frontend/src/components/{atlas/AtlasDirectoryGrid,atlas/AtlasPagination,graph/GraphNotices,graph/HierarchicalLimitNotice,inspector/BreakdownTable,inspector/InspectorHeader,inspector/PropertiesTable}.tsx`, `frontend/src/mcp-widget.tsx`, `frontend/src/mcp-widget.css`, `frontend/src/styles/{responsive,shell}.css`, the related component/style tests, new `WorkspaceHeading.test.tsx`, and `.ralph-tui/progress.md`.
- **Manual verification (production build):** default landing (49 nodes/104 relationships); all three presets; Enter search `KPC` (13/30); Canvas force-directed → hierarchical → circular; hierarchy guardrail at 501 nodes with circular action; max-node expansion 29/41 → 35/60; Browse selection `Klebsiella pneumoniae` (126/125); Pathway `Klebsiella pneumoniae → carbapenem` (96/274, 91 genes/3 mechanisms); inspector Overview/prevalence and row expansion; Atlas page 1→2 (1–12 then 13–24 of 413) and card handoff; MCP widget opened directly at 320×640 in light/dark host themes with no exceptions. All flows passed.
- **Responsive/theme result:** 320 px shell, Canvas, inspector, Browse, Pathway, and Atlas have no document-level horizontal overflow; graph controls remain in bounds and the inspector becomes a full-width overlay with its close action available. The Atlas dimension tablist scrolls locally and keyboard ArrowRight brings “Mechanisms” fully into view. Keyboard focus rings were confirmed on search, select, and breakdown controls. Theme tokens rendered correctly for shell/sidebar/canvas/inspector/Atlas in both themes.
- **Verification:** `npm run typecheck`, `npm run lint`, `npm test` (41 files, 289 tests), `npm run build`, `npm run build:mcp` (one self-contained 3,881,278-byte HTML file), `npm run budgets` (seed 8,032,745 / 456,240 gzip; JS 1,716,267 / 464,901 gzip; WASM 7,131,140 raw), and `npm run smoke:preview` all pass.
- **Learnings:**
  - NDL Drawer inline `position: relative` and `min-width: 22rem` override ordinary responsive CSS; mobile overlays need `!important` for position and minimum width.
  - NDL tablists can retain a nonzero `scrollLeft` even with hidden scroll arrows; `overflow: clip` prevents the first tab from clipping while keeping keyboard navigation intact.
  - Browser screenshots at short mobile heights caught legend/empty-state overlap that DOM assertions alone missed; hiding the legend only for empty graphs is the smallest robust fix.
---
