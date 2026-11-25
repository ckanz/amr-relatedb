# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- **Shared NVL styling:** All node/relationship visual encoding lives in `frontend/src/graph/nvlStyling.ts`. Import helpers/colors from there instead of re-declaring them in components. `LABEL_COLORS` stays in `frontend/src/types/amr.ts`.
- **Optional style overrides:** Styling helpers take an options object with defaults, e.g. `toNvlNode(node, { selectedNodeId = null, compact = false } = {})`. Use conditional object spread (`...(compact ? {} : { caption })`) so compact output truly omits keys rather than setting them to `undefined`.
- **Byte-identical assertions:** When refactoring object builders, assert both `toEqual(expected)` and `JSON.stringify(actual) === JSON.stringify(expected)` so key insertion order is preserved.
- **Component-local legend:** `GraphLegend` and its `NODE_LABELS` list intentionally stay in `GraphCanvas.tsx`; only colors/converters move to the shared module.
- **jsdom component tests:** Keep Vitest's global environment `node`. Component tests start with `// @vitest-environment jsdom`, then `import '../../test/setupDom'` for browser stubs (`matchMedia`, `ResizeObserver`, `IntersectionObserver`, `window.scrollTo`, and `Element.prototype.scrollTo`). Import `cleanup` and call `afterEach(cleanup)` explicitly because Vitest globals are off, so RTL auto-cleanup does not register. Avoid needing `@testing-library/jest-dom` by asserting with plain matchers (`document.body.contains(...)`).
- **Zero-preserving hub aggregates:** In Relate Cypher, use `OPTIONAL MATCH ... WHERE ...` followed by `WITH hub, count(DISTINCT g)` and `count(DISTINCT CASE WHEN ... THEN g END)` to retain hubs with no matching edges while counting filtered genes and subsets. For hub-centered graphs, fetch the hub separately and use `mergeGraphData(hub, neighborhood.data)` so node-only results work and entities stay deduplicated.
- **Value-keyed card queries:** When a component receives a filters object, memoize a new query-filter object from its primitive fields and depend on that memoized object plus primitive entity IDs. Equal filter objects then reuse the query effect, while actual value changes re-query. Guard every async completion with an effect-local `active` flag to prevent stale or post-unmount reducer updates.
- **Keyed pagination resets:** Associate requested page state with a key built from primitive directory controls/filter values, deriving page 1 on a key mismatch. Render the query-returned clamped page without writing it back to requested state, so clamping does not trigger a redundant directory request.
- **Mode-preserving view switches:** Keep filters, theme, and active query in the parent while conditionally rendering only the mode-specific workspace. Route sidebar presets and navbar searches through one query callback that also selects Canvas, so every query activation follows the same handoff path.
- **Query-driven inspector focus:** When a resolved query must select a node, dispatch `replaceGraph(result.data)` and then `setSelectedNodeId(...)` once in the existing active-flag-guarded success handler. Depend on the stable setter, not `selectedNodeId`, so selection does not retrigger the query or create a render loop.
- **Responsive Atlas layout:** Use explicit grid breakpoints (1 column below 40rem, 2 at 40rem, 3 at 64rem, 4 at 90rem) and keep the original auto-fill grid only at 120rem+. The Atlas toolbar is one column on mobile, two columns with a full-width search at medium widths, and three columns at 64rem+.
- **Needle Flex wrapping:** Needle `Flex` writes `flex-flow` inline, so a CSS-only `flex-wrap` rule loses. Pass the `flexWrap="wrap"` prop when responsive wrapping is required; otherwise the nav or toolbar can force horizontal page overflow.

---


## 2026-11-25 - US-001
- Extracted all NVL node/relationship styling into `frontend/src/graph/nvlStyling.ts`: color constants, `toHarborsPrevalence`, `toNvlNode` (with `selectedNodeId`/`compact` options), and `toNvlRelationship` (with `compact` option). `LABEL_COLORS` remains sourced from `types/amr.ts`.
- Updated `GraphCanvas.tsx` to import the shared helpers/colors and deleted its local copies. `GraphLegend` and its `NODE_LABELS` were left unchanged.
- Added `frontend/src/graph/__tests__/nvlStyling.test.ts` covering priority/non-priority sizing, selected state, plasmid vs non-plasmid HARBORS colors/widths, default relationship styling, compact caption/size/width behavior, prevalence normalization, and byte-identical Canvas-equivalent objects (including key order via `JSON.stringify`).
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (12 files / 80 tests), and `npm run build` all pass.
- **Learnings:**
  - `tsconfig.app.json` enables `verbatimModuleSyntax` and `noUnusedLocals`, so moved type imports must use `import type` and every stale import (`isPlasmidBorne`, `HarborsPrevalence`, `GraphNode`, `GraphRel`) has to be removed from `GraphCanvas.tsx`.
  - Object key insertion order matters for the "byte-identical" criterion; build the returned objects in the original order and omit compact captions with conditional spread.
  - Vitest runs in the `node` environment and picks up `src/**/__tests__`; no extra config is needed for pure TS helpers.
---

## 2026-11-25 - US-002
- Added React 19-compatible component-testing devDependencies to `frontend/package.json` and refreshed `frontend/package-lock.json`: `jsdom@^31.0.1`, `@testing-library/react@^16.3.3`, `@testing-library/dom@^10.4.2`, `@testing-library/user-event@^14.6.13`.
- Created `frontend/src/test/setupDom.ts` with jsdom-safe stubs for `window.matchMedia` (including add/remove listener APIs), `ResizeObserver`, `IntersectionObserver`, and `window.scrollTo`.
- Added `frontend/src/components/__tests__/componentSmoke.test.tsx`: opts into jsdom via docblock, imports `setupDom`, renders a Needle `ReadOnlyTag` plus an accessible button, asserts both are in the document, and clicks the button via `user-event`.
- Did not change `vite.config.ts`; the global Vitest environment remains `node`. Existing tests were untouched.
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (13 files / 81 tests), and `npm run build` all pass.
- **Learnings:**
  - `setupDom.ts` can assign the browser stubs at module import time because Vitest creates the jsdom environment before loading test modules.
  - RTL's automatic cleanup only registers when a global `afterEach` exists. With Vitest globals disabled, tests must import `cleanup` and call `afterEach(cleanup)` themselves.
  - `@testing-library/jest-dom` was intentionally not added; the smoke test uses plain assertions so no extra matcher setup is required.
---

## 2026-11-25 - US-003
- Added `frontend/src/db/atlasQueries.ts` with Atlas directory types, filter-aware Pathogen/DrugClass/Mechanism summaries, deterministic sorting and pagination, one-query dimension counts, and bounded card/full hub graphs with guaranteed hub nodes and deduplicated `GraphData`.
- Directory aggregates use active perfect/strict prevalence and active plasmid percentages, distinct gene counts, priority-aware pathogen contributions, one-decimal plasmid shares, trimmed case-insensitive name filtering, and clamped empty/non-empty pages.
- Added `frontend/src/db/__tests__/atlasQueries.test.ts` with 18 offline tests covering all dimensions, filters, strict variants, plasmid counts/shares, all sort keys, filter text, pagination/clamping, dimension counts, node details agreement, bounded/deduplicated graphs, and zero-edge graphs. A configured full-seed run logged `Atlas Pathogen directory elapsed_ms: 12.0` without a wall-clock assertion.
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (14 files / 99 tests), and `npm run build` all pass.
- **Learnings:**
  - Relate supports filtered `OPTIONAL MATCH` plus `count(DISTINCT CASE WHEN ... THEN g END)`, which preserves zero-count hubs and avoids per-hub count requests.
  - Fetching the hub node independently and merging it with `expandNodeNeighborhood` guarantees node-only graphs under restrictive filters while preserving relationship bounds and deduplication.
  - Case-insensitive name comparisons should fall directly back to ID comparison when folded names tie, avoiding an extra case-sensitive name ordering between the specified keys.
---

## 2026-11-25 - US-004
- Implemented `AtlasCard` as a native activatable button with a color-coded hub header, conditional Priority tag, clinical metric row, fixed 16:10 thumbnail, compact circular SVG graph, loading skeleton, inline error, and zero-relationship message.
- Card graphs load through `getAtlasCardGraph(id, label, filters, 30)` with value-based filter memoization and guarded async reducer updates; equal filter objects do not re-query and stale/unmounted completions are ignored.
- Added card hover elevation, focus-visible ring, and stable preview-state styling in `frontend/src/App.css`.
- Added 9 offline jsdom tests covering NVL props and compact/plasmid styling, header/tag/metrics, loading/error/empty states, mouse and keyboard activation, and filter query deduplication.
- Files changed: `frontend/src/components/AtlasCard.tsx`, `frontend/src/components/__tests__/AtlasCard.test.tsx`, `frontend/src/App.css`, `.ralph-tui/progress.md`.
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (15 files / 108 tests), and `npm run build` all pass.
- **Learnings:**
  - Memoizing query filters from primitive values satisfies React Hooks dependency checking while preventing re-queries for newly allocated but equal filter objects.
  - Absolutely positioning thumbnail state content inside an `aspect-ratio: 16 / 10` container keeps loading, error, empty, and resolved snapshots from affecting the preview box's size.
  - Native `<button type="button">` behavior supplies exactly one click callback for pointer, Enter, and Space activation without custom keyboard handlers.
---

## 2026-11-25 - US-005
- Implemented `AtlasView` with accessible dimension tabs and count badges, all three sort options, a trimmed 200 ms quick filter, 12/24 page sizes, a current-page-only responsive card grid, loading skeletons, empty/error/not-ready states, and Previous/Next pagination with range text.
- Directory and count requests use value-keyed filters and active-flag stale-response guards. Requested page state is keyed by all directory controls/filter values for automatic page-one resets; returned page clamping is rendered without an extra query.
- Added 13 offline jsdom tests covering query arguments, count badges, dimension/sort/page-size controls, fake-timer debounce and clearing, pagination/ranges/clamping, every page-reset trigger, loading/empty/disabled states, stale responses, query deduplication, and card selection.
- Files changed: `frontend/src/components/AtlasView.tsx`, `frontend/src/components/__tests__/AtlasView.test.tsx`, `frontend/src/App.css`, `frontend/src/test/setupDom.ts`, `.ralph-tui/progress.md`.
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (16 files / 121 tests), and `npm run build` all pass.
- **Learnings:**
  - NDL Tabs call `Element.prototype.scrollTo` when a tab is selected; jsdom needs an element-level stub in addition to `window.scrollTo` to avoid asynchronous uncaught errors.
  - Keeping the requested page separate from the response's clamped page lets footer controls use the clamped value without feeding it back into the query effect and causing a second request.
  - Needle `Select` options are practical to exercise with real `user-event` interactions via their combobox and option roles; only the debounce test needs fake timers and `fireEvent`.
---

## 2026-11-25 - US-006
- Added a controlled Canvas/Atlas Needle Tabs switcher to `TopNavBar`, with accessible labels, active/disabled states, and view-mode callbacks.
- Added App-owned `viewMode` state defaulting to Canvas. Atlas mode renders `AtlasView` with shared filters/readiness and a Canvas handoff callback, an Atlas heading/description, and no Canvas counts, graph, or inspector; the sidebar and theme wrapper remain shared.
- Routed sidebar preset and navbar search activation through a common callback that applies the query and returns to Canvas.
- Added four offline jsdom tests covering switcher labels, both active states, both callback values, and disabled behavior.
- Files changed: `frontend/src/App.tsx`, `frontend/src/components/TopNavBar.tsx`, `frontend/src/components/__tests__/TopNavBar.test.tsx`, `frontend/src/App.css`, `.ralph-tui/progress.md`.
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (17 files / 125 tests), and `npm run build` all pass.
- **Learnings:**
  - Needle Tabs provide the required segmented-control semantics without a tab panel for this navigation-only use; `aria-selected` and `aria-disabled` are reliable plain-matcher test targets.
  - A single mode-aware query callback keeps preset/search behavior consistent while leaving filters and theme untouched by workspace switching.
---

## 2026-11-25 - US-007
- Added the `hub` `ActiveQuery` variant and routed it through `getFullHubSubgraph(hubId, dimension, filters, 100)`, wrapping its `GraphData` in the standard `{ data, truncated, elapsedMs }` result with wall-clock elapsed timing.
- Moved/exported `getActiveViewTitle` from `queryPresets.ts` and added the `Hub: {hubName}` title while preserving search/preset behavior and the default query.
- Wired Atlas card selection through the common query callback to set the hub query and return to Canvas. The existing guarded query effect now selects the hub immediately after replacing the graph, including for node-only results, without depending on selection or view mode.
- Added offline hub execution/title coverage using a node-only graph fixture, verifying arguments, result shape, truncation, and elapsed time.
- Files changed: `frontend/src/queryPresets.ts`, `frontend/src/App.tsx`, `frontend/src/__tests__/queryPresets.test.ts`, `.ralph-tui/progress.md`.
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (17 files / 126 tests), and `npm run build` all pass.
- **Learnings:**
  - Selecting the hub in the existing query promise success handler preserves reducer ordering (`replace` then `select`) and avoids a selection-driven effect loop; filter changes naturally re-run the same hub query.
  - View mode is deliberately absent from the query effect dependencies, so Atlas/Canvas switches alone do not re-query or alter graph selection.
---

## 2026-11-25 - US-008
- Added token-only responsive Atlas styling in `frontend/src/App.css`: explicit 1/2/3/4+ column breakpoints, a wrapping one/two/three-column toolbar, scrollable tab strip without a persistent scrollbar, fixed 16:10 thumbnails with borders, media/status surfaces, and distinct hover/focus-visible/active/disabled states for cards, tabs, toolbar controls, and pagination.
- Added `flexWrap="wrap"` to the Needle `Flex` in `TopNavBar`; its inline `flex-flow` previously overrode the CSS wrap rule and caused horizontal page overflow at 375/800 px.
- Files changed: `frontend/src/App.css`, `frontend/src/components/TopNavBar.tsx`, `.ralph-tui/progress.md`.
- Automated gates from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (17 files / 126 tests), `npm run build`, and `npm run smoke:preview` all pass.
- **Manual verification (local Chromium against `npm run dev`, plus production `vite preview`):**
  - WASM hydration reached “Local database ready”; Atlas navigation loaded 9 priority pathogens with 12/24 page sizes and all three tab counts.
  - Full unfiltered directory showed 413 Pathogens over 35 pages, 53 Drug Classes over 5 pages, and 8 Mechanisms on 1 page. Pages 2–5 showed correct ranges/cards.
  - Priority-only off changed Pathogens from 9 to 413. Raising minimum prevalence to 5% changed card metrics (e.g. Pseudomonas 208→63 genes) and thumbnail hashes, while the directory data stayed otherwise correct.
  - Every thumbnail measured 1.6 (16:10) with `overflow: hidden`; jobs rendered as SVG with `disableWebGL`.
  - Responsive widths 375/800/1100/1440 produced 1/2/3/4 columns, no toolbar/grid overlap, no horizontal overflow, and a wrapped nav.
  - Computed light/dark styles showed themed card backgrounds, borders, titles, metrics, thumbnails, and dark empty-state surfaces. Dark mode settled to dark cards with light text.
  - Paging several pages produced 0 canvas/WebGL contexts and no “Too many active WebGL contexts” warnings; heap usage fell after paging rather than growing unbounded.
  - Clicking Klebsiella pneumoniae opened Canvas with 101 nodes/100 relationships and the inspector focused on the hub. Raising minimum prevalence re-queried to 29 nodes/28 relationships while keeping the inspector on Klebsiella.
  - Production preview loaded Atlas with 9 cards and reported no runtime, console, or log errors.
- **Learnings:**
  - `scrollbar-width: none` plus the WebKit pseudo-element avoids a permanent tab scrollbar while retaining touch/keyboard access to overflowing dimension tabs.
  - Needle selects are more reliably exercised in browser checks with real CDP ArrowDown/End/Enter key events than with synthetic DOM mouse events.
  - Theme background transitions can make immediate computed-style probes misleading; wait for the 160 ms transition before judging dark-mode contrast.
---
