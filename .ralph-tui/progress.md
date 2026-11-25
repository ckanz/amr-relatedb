# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- Query budget defaults belong in optional trailing `limit` parameters using `queryLimits(filters.maxNodes)`, so explicit limits still override the selected tier.
- Cypher parameter mappers explicitly allowlist filter fields; UI-only options such as `maxNodes` and graph display options must not be added to query parameters.
- Reuse exported aggregate helpers across views, then apply view-specific zero-row exclusion and ordering in memory so the underlying Cypher cannot drift.
- Component tests opt into jsdom per file with a `// @vitest-environment jsdom` docblock and a side-effect import of `../../test/setupDom`; the global Vitest environment stays `node` for the WASM/Relate suites.
- Reset dismissible graph notices by keying a local-state notice component on the inputs that should re-arm it (for example requested layout and node count); inactive states unmount the notice, avoiding effect-driven state resets.
- Async directory components use a request-generation ref invalidated on cleanup and reducer dispatches for loading/success/failure; this ignores stale responses and avoids synchronous `setState`-in-effect lint violations.
- Needle `Typography` accepts ARIA roles through `htmlAttributes={{ role: 'status' }}` rather than a direct `role` prop.
- NVL hierarchical layouts use `disableWebWorkers: true` behind the 250-node guardrail so query-driven graph replacements cannot race an in-flight worker message; keep unclustered layout options stable by depending on a nullable active `clusterBy`, not the node-derived callback when clustering is off.
- Needle `Tabs` can programmatically scroll its outer `overflow: hidden` element via `scrollTabIntoView` even when the inner tab container fits; size the tabs to fit and use `overflow: clip` on the outer element, with an inset focus outline.

---

## 2026-11-25 - US-001
- Added shared layout, maximum-node, and graph-display types and defaults; added the pure four-tier query limit lookup with runtime validation.
- Wired search, expansion, and superbug-hub default budgets to `filters.maxNodes`, including tier-aware expansion truncation notices and preserved explicit-limit overrides.
- Propagated `maxNodes` through reconstructed Atlas filters while preserving Atlas aggregate parameters and fixed 30-neighbor/100-relationship limits.
- Added lookup and mocked Cypher limit tests for all required tiers, invalid values, and explicit overrides.
- Files changed: `frontend/src/types/amr.ts`, `frontend/src/db/queryLimits.ts`, `frontend/src/db/queries.ts`, `frontend/src/hooks/useNodeExpansion.ts`, `frontend/src/components/AtlasView.tsx`, `frontend/src/components/AtlasCard.tsx`, `frontend/src/db/__tests__/queryLimits.test.ts`, `frontend/src/db/__tests__/queries.limits.test.ts`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Default parameters can reference earlier parameters, keeping tier-derived limits concise without changing explicit-call behavior.
  - Atlas components rebuild memoized filter objects, so newly required fields must be included in both the object and dependency list to avoid stale values.
  - The superbug-hub ranking query has no `$limit` parameter; its pathway budget appears in subsequent per-hub queries after division by the actual ranking row count.
  - `Object.hasOwn` validates tier keys safely, including values that would otherwise resolve through object prototypes.
---

## 2026-11-25 - US-002
- Added filter-aware Browse directory queries for all three dimensions by reusing the exported Atlas hub-summary aggregate, with Browse-specific zero-gene exclusion and deterministic sorting.
- Added bounded hub subgraphs that reuse neighborhood expansion and fetch a missing hub with one label-specific node query, plus strict resistance pathways that limit pathway rows before expanding mechanisms and return endpoint-only graphs when absent.
- Added fixture-backed Browse tests and one real-seed timing pass for every dimension; verified typecheck, lint, and the full frontend test suite.
- Files changed: `frontend/src/db/atlasQueries.ts`, `frontend/src/db/browseQueries.ts`, `frontend/src/db/__tests__/browseQueries.test.ts`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Pathway truncation must be based on the pre-mechanism pathway set, not returned row count, because `OPTIONAL MATCH` can multiply rows for genes with multiple mechanisms.
  - Returning the selected gene id alongside graph entities allows truncation to count unique pathway genes without affecting graph transformation.
  - Real-seed Browse timings in the verification run were Pathogen 13.8 ms, DrugClass 123.4 ms, and Mechanism 56.2 ms.
---

## 2026-11-25 - US-003
- Extended the existing jsdom setup with an `HTMLElement.prototype.scrollIntoView` stub while preserving all Atlas-era browser stubs.
- Updated the smoke component test to render a Needle `SegmentedControl` plus a button, verify both are in the document, and exercise their interactions.
- Confirmed the jsdom/RTL devDependencies and lockfile are unchanged, Vitest's global environment remains `node`, and existing tests need no edits.
- Files changed: `frontend/src/test/setupDom.ts`, `frontend/src/components/__tests__/componentSmoke.test.tsx`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Needle `SegmentedControl.Item` uses `aria-label` from `description` when present; otherwise its accessible name comes from its text children, so role queries can target segment text directly.
  - The `SegmentedControl` parent has no disabled prop in the installed Needle API; disabled state belongs on each `SegmentedControl.Item`.
  - jsdom lacks `scrollIntoView`, so components that focus or reveal elements need the prototype stub in addition to the existing scroll stubs.
---

## 2026-11-25 - US-004
- Added App-owned layout, layout-pinned, and graph-display state and passed them through required `GraphCanvas` props without adding layout state to the query effect.
- Added force-directed, hierarchical, and circular controls; memoized NVL layout options; stable ResistanceGene family clustering; and the 250-node hierarchical fallback with a dismissible circular-layout action.
- Added a ref-forwarding NVL component test suite covering all layouts, clustering, option identity, guardrail limits and reset behavior, fitting, selection, and disabled controls.
- Files changed: `frontend/src/App.tsx`, `frontend/src/components/GraphCanvas.tsx`, `frontend/src/components/__tests__/GraphCanvas.layout.test.tsx`, `.ralph-tui/progress.md`.
- **Learnings:**
  - A shared frozen empty `LayoutOptions` object plus memoized hierarchical options keeps NVL props stable while ensuring the force-directed fallback never inherits hierarchical options.
  - Keying the guardrail notice by requested layout and node count resets dismissal without an effect; switching away from hierarchical also unmounts and re-arms it.
  - Needle `SegmentedControl` accepts its accessible group label through `htmlAttributes`, while item `description` supplies each icon-only button's accessible name.
  - NVL's `LayoutOptions` union requires narrowing with `'clusterBy' in options` in tests, and a partial forwarded NVL ref mock needs an `unknown` intermediate cast.
  - Verified `npm run typecheck`, `npm run lint`, and `npm test` (21 files, 161 tests) from `frontend/`.
---

## 2026-11-25 - US-005
- Added the four-option Maximum nodes select and gene-family grouping switch to the Refine section, with separate filter and display-option callbacks and complete disabled-state wiring.
- Connected the existing App-owned display-options setter to the sidebar while preserving the same display-options object passed to GraphCanvas; existing filter dependencies continue to re-run queries and update expansion budgets.
- Added jsdom sidebar tests for preset descriptions, maximum-node options and merged filter updates, display-only family toggling, and all disabled controls.
- Files changed: `frontend/src/components/ExplorerSidebar.tsx`, `frontend/src/App.tsx`, `frontend/src/components/__tests__/ExplorerSidebar.test.tsx`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Needle switches expose the ARIA `switch` role (not `checkbox`), while their native `disabled` and `checked` properties remain directly assertable.
  - Deriving select labels with a fixed `en-US` locale keeps the `1,000` option deterministic across environments.
  - Verified `npm run typecheck`, `npm run lint`, and `npm test` (22 files, 165 tests) from `frontend/`.
---

## 2026-11-25 - US-006
- Added the `browseHub` active-query variant with unchanged Browse result passthrough and titles while preserving the Atlas hub's fixed 100-relationship route.
- Added Presets/Browse sidebar tabs and a filter-aware entity browser for pathogens, drug classes, and mechanisms with client-side name filtering, native accessible buttons, metadata, and loading/error/empty/stale-response handling.
- Browse selections now use circular layout unless the user pinned a layout; both hub variants select their returned hub node after graph replacement so zero-relationship hubs open the inspector.
- Added query, sidebar, and entity-browser tests covering routing, tab behavior, selection forwarding, dimensions, filters, metadata, keyboard activation, async states, and stale responses.
- Files changed: `frontend/src/queryPresets.ts`, `frontend/src/App.tsx`, `frontend/src/App.css`, `frontend/src/components/ExplorerSidebar.tsx`, `frontend/src/components/EntityBrowserPanel.tsx`, `frontend/src/__tests__/queryPresets.test.ts`, `frontend/src/components/__tests__/ExplorerSidebar.test.tsx`, `frontend/src/components/__tests__/EntityBrowserPanel.test.tsx`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Needle `Tabs.TabPanel` mounts only the active panel, so the Browse directory does not issue queries while Presets is selected.
  - A reducer `start` dispatch is accepted by the React hooks lint rules where synchronous individual state setters in an effect are rejected.
  - Native entity buttons provide Enter/Space activation without custom key handlers; a generation guard prevents older deferred directory responses from replacing a newer dimension.
  - Verified `npm run typecheck`, `npm run lint`, and `npm test` (23 files, 181 tests) from `frontend/`.
---

## 2026-11-25 - US-007
- Added the pathway active-query variant, typed resistance-pathway routing, and pathogen/drug-class view titles.
- Added the Pathway sidebar tab and searchable Pathogen/Drug class finder with independent filter-aware option loading, stale-response protection, errors, submit gating, and four-value query payloads.
- Pathway queries now pin the hierarchical Canvas layout; query state tracks empty/found results, and successful graphs provide resistance-gene and mechanism counts to the panel.
- Added selection-matched empty-pathway guidance that clears on selection/filter changes and re-arms for fresh results, plus query, sidebar, and panel tests.
- Files changed: `frontend/src/queryPresets.ts`, `frontend/src/App.tsx`, `frontend/src/App.css`, `frontend/src/components/ExplorerSidebar.tsx`, `frontend/src/components/PathwayFinderPanel.tsx`, `frontend/src/__tests__/queryPresets.test.ts`, `frontend/src/components/__tests__/ExplorerSidebar.test.tsx`, `frontend/src/components/__tests__/PathwayFinderPanel.test.tsx`, `.ralph-tui/progress.md`.
- **Learnings:**
  - A pathway-specific overload preserves the `PathwayQueryResult` return type for direct pathway calls while the general active-query route remains a union for App's reducer.
  - Empty-result notices need both selection identity and submitted-filter identity; clearing on filter changes and re-arming from the null/loading result state prevents stale notices without hiding fresh empty results.
  - Needle `Typography` roles belong in `htmlAttributes`, while Needle `Select` exposes React Select's `isSearchable` and `isLoading` through `selectProps`.
  - Verified `npm run typecheck`, `npm run lint`, and `npm test` (24 files, 193 tests) from `frontend/`.
---

## 2026-11-25 - US-008
- Added the required styling hooks and token-based light/dark, hover, focus, selected, and disabled styles; capped the entity list at 18rem with independent scrolling and safe long-name/badge wrapping.
- Made canvas controls wrap within the viewport, kept the sidebar data note last and non-shrinking, fixed oversized sidebar icons and tab clipping, and removed the fixed body minimum width that caused a 320px horizontal scrollbar.
- Fixed a browser-only NVL hierarchical race by using the synchronous fallback worker behind the existing 250-node guardrail and keeping unclustered layout options stable across graph replacements; added a regression test.
- Completed Chromium verification for landing/layouts/selection, node tiers and guardrail, clustering, Browse refresh, found/empty Pathway flows, both themes, long names, Atlas thumbnails/pagination/handoff, keyboard focus, and 320px layout; detailed results are in the US-008 story notes.
- Files changed: `frontend/src/App.css`, `frontend/src/index.css`, `frontend/src/components/GraphCanvas.tsx`, `frontend/src/components/ExplorerSidebar.tsx`, `frontend/src/components/EntityBrowserPanel.tsx`, `frontend/src/components/PathwayFinderPanel.tsx`, `frontend/src/components/__tests__/GraphCanvas.layout.test.tsx`, `tasks/prd-full-graph-navigation-layouts-clustering-entity-browser.json`, `.ralph-tui/progress.md`.
- **Learnings:**
  - NVL 2.1's asynchronous hierarchical worker can leave nodes at `(0,0)` when a query replaces the graph while an earlier layout is computing; the synchronous fallback is deterministic at the guarded maximum of 250 nodes and preserves true left-to-right ranks.
  - A node-derived `clusterBy` callback must not be a layout-options dependency while clustering is disabled, or every graph replacement changes the options identity and triggers an unnecessary relayout.
  - A fixed `body` minimum width equal to the viewport still creates horizontal overflow when a non-overlay vertical scrollbar consumes width.
  - Verified `npm run typecheck`, `npm run lint`, `npm test` (24 files, 194 tests), `npm run build`, and `npm run smoke:preview` from `frontend/`.
---
