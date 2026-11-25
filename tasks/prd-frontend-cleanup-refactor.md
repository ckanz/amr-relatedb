# PRD: Frontend Cleanup, Refactoring & Test Hardening

## Overview

The AMR Graph Explorer frontend has grown organically across the Atlas, full-graph navigation, and MCP widget epics. It now contains 32 source files and 5,342 lines of frontend source, with 28 test files and 4,710 lines of tests. Behavior is well covered overall, but several structural issues make future work harder:

- `frontend/src/App.css` is a 1,233-line monolith covering every feature.
- `InspectorDrawer.tsx` (566 lines), `App.tsx` (419), `AtlasView.tsx` (400), and `GraphCanvas.tsx` (394) mix orchestration, state machines, and presentation.
- Query parameter mapping, sorting comparators, async loading/race protection, and test setup are duplicated.
- Most exported frontend APIs have no JSDoc, while the codebase is not over-commented.
- Critical behavior in `App`, `GraphCanvas`, `InspectorDrawer`, and `LoadingOverlay` has weaker test coverage than the query and directory layers.

This epic performs a controlled cleanup without changing product behavior or query semantics. Only consistency and accessibility fixes are allowed as visible changes. The four largest components will be split, the stylesheet will be reorganized by feature, duplication will be consolidated, public APIs will be documented, and critical test gaps will be closed. The standalone app and MCP widget must continue to build and behave identically.

## Baseline

- Frontend source: 32 files, 5,342 lines.
- Frontend tests: 28 files, 4,710 lines; 206 tests passing before this epic.
- Largest source files:
  - `frontend/src/App.css` — 1,233 lines
  - `frontend/src/components/InspectorDrawer.tsx` — 566 lines
  - `frontend/src/App.tsx` — 419 lines
  - `frontend/src/components/AtlasView.tsx` — 400 lines
  - `frontend/src/components/GraphCanvas.tsx` — 394 lines
- Explicitly out of scope for component splitting: `ExplorerSidebar.tsx` (318 lines) and `mcp-widget.tsx` (320 lines).
- No frontend source contains TODO/FIXME/HACK markers or broad lint suppressions.
- Most source files contain zero JSDoc; `useNodeExpansion`, `mcp-widget`, `graphQuery`, and `setupDom` contain the few existing documentation examples.

## Goals

- Reduce the four target components to focused modules of approximately 250 lines or fewer.
- Replace the monolithic `App.css` with feature-oriented stylesheets without changing visual behavior.
- Remove duplicated query-param mapping, sorting, type guards, async loading, and test utilities.
- Document exported frontend APIs and complex internals without adding comments that merely restate code.
- Add regression and critical-path tests for orchestration, canvas interactions, inspector presentation, and loading UI.
- Apply only consistency/accessibility fixes such as labels, focus visibility, disabled states, and copy consistency.
- Preserve standalone app behavior, query results, Atlas behavior, the MCP widget bundle, and existing size budgets.

## Quality Gates

Run from the repository root. These commands must pass for every user story:

- `cd frontend && npm run typecheck` — TypeScript checks
- `cd frontend && npm run lint` — ESLint
- `cd frontend && npm test` — Vitest

The final story must also pass:

- `cd frontend && npm run build` — standalone production build
- `cd frontend && npm run build:mcp` — single-file MCP widget build and artifact check
- `cd frontend && npm run budgets` — existing bundle and seed budgets
- `cd frontend && npm run smoke:preview` — static production smoke test

For the final story, execute and record the manual verification checklist in the story notes. Do not add Playwright, Cypress, visual-regression tooling, coverage thresholds, or new browser-automation dependencies.

## User Stories

### US-001: Consolidate shared query parameters, sorting, and guards

**Description:** As a frontend maintainer, I want repeated low-level helpers in one place so that query and directory modules cannot drift.

**Acceptance Criteria:**
- [ ] Add `frontend/src/db/queryParams.ts` exporting a single function that maps `QueryFilters` to the Cypher parameter object containing only `priorityOnly`, `minPrevalence`, and `includeStrictVariants`.
- [ ] Replace the local `queryFilters` helpers in `frontend/src/db/queries.ts` and `frontend/src/db/atlasQueries.ts`, and the manually repeated parameter object in `frontend/src/db/browseQueries.ts`, with the shared mapper.
- [ ] Add one shared sorting utility module exporting case-insensitive `compareNames` and deterministic `compareIds`; remove the duplicate implementations from `atlasQueries.ts` and `browseQueries.ts`.
- [ ] Add one shared `isRecord` guard module and use it from `frontend/src/db/transform.ts` and `frontend/src/mcp-widget.tsx` where the guard semantics are identical; do not move widget-specific graph/filter validation into the generic utility.
- [ ] Add focused unit tests for the shared mapper, sort comparators, and record guard.
- [ ] Existing query, Atlas, Browse, transform, and widget tests pass without changed expected query parameters or ordering.

### US-002: Extract shared async loading and test utilities

**Description:** As a frontend maintainer, I want stale-response-safe loading logic and common test setup reused so that components and tests stop repeating the same state machine.

**Acceptance Criteria:**
- [ ] Add a generic async-resource hook under `frontend/src/hooks/` that exposes loading, success, and error state, ignores stale responses after dependency changes or unmount, and supports an optional disabled/no-query mode.
- [ ] Replace the duplicated generation-ref plus start/success/failure reducers in `EntityBrowserPanel.tsx` and `PathwayFinderPanel.tsx` with the shared hook.
- [ ] Use the hook in `AtlasCard.tsx` if it can do so without weakening its per-card query behavior; otherwise document why it remains separate.
- [ ] Keep `AtlasView`'s keyed pagination/count state separate where page-clamping semantics make the generic hook inappropriate.
- [ ] Add `frontend/src/test/componentTestUtils.tsx` or equivalent shared test helpers for `deferred`, graph-state fakes, expansion fakes, default filters, and repeated component render setup.
- [ ] Replace duplicated `deferred`, `makeGraphState`, `makeExpansion`, and repeated filter fixtures in component/hook tests with the shared helpers where they are semantically identical.
- [ ] Add tests for the async hook covering success, error, stale resolution, cleanup, and disabled mode.
- [ ] Existing Browse, Pathway, Atlas, expansion, and widget tests remain behaviorally unchanged.

### US-003: Split GraphCanvas into focused modules

**Description:** As a maintainer, I want the canvas component to focus on composition so that rendering controls, overlays, and layout state can evolve independently.

**Acceptance Criteria:**
- [ ] Extract `GraphLegend`, `HierarchicalLimitNotice`, and the canvas control toolbar into separate component files under `frontend/src/components/graph/` or equivalent.
- [ ] Extract layout derivation into a hook, covering effective layout, gene-family map/cluster callback, layout options, and NVL options with stable identities.
- [ ] `frontend/src/components/GraphCanvas.tsx` is at most 250 lines and contains orchestration/composition rather than the extracted presentational blocks.
- [ ] Preserve current NVL callbacks, fit behavior, WebGL fallback, selected-node behavior, layout switching, guardrail dismissal/reset, class names, and accessible labels.
- [ ] Add direct tests for node click/canvas click/double-click wiring, fit/zoom/clear controls, guardrail behavior, and disabled controls where existing coverage is missing.
- [ ] Existing `GraphCanvas.layout.test.tsx` and MCP widget tests pass with imports updated as needed.

### US-004: Split InspectorDrawer into presentation and data-loading modules

**Description:** As a maintainer, I want the inspector's loading orchestration and its tables/header presentation separated so that each can be understood and tested independently.

**Acceptance Criteria:**
- [ ] Extract `PropertiesTable`, `BreakdownTable`, and the inspector header/badges into separate component files.
- [ ] Extract inspector loading, refresh-without-flash, breakdown limits, and error state into a dedicated hook or state module.
- [ ] `frontend/src/components/InspectorDrawer.tsx` is at most 250 lines and retains the existing `loaders` injection contract.
- [ ] Preserve tabs, prevalence badge, expand-neighbor action, drawer close/resize behavior, empty/loading/error states, and CSS class names.
- [ ] Add tests for rendered node properties, priority/plasmid badges, prevalence rows, tab switching, empty breakdown, and expand action.
- [ ] Existing loader tests continue to pass unchanged in behavior.

### US-005: Split AtlasView into toolbar, grid, pagination, and directory hook

**Description:** As a maintainer, I want Atlas directory state and presentation separated so the view is easier to change without touching unrelated markup.

**Acceptance Criteria:**
- [ ] Extract Atlas toolbar controls, grid/card rendering, and pagination/footer into separate components.
- [ ] Extract directory/count loading, request keys, stale-response handling, page clamping, and debounced filter state into a focused Atlas hook.
- [ ] `frontend/src/components/AtlasView.tsx` is at most 250 lines.
- [ ] Preserve dimension counts, sort/page-size options, quick-filter debounce, page reset/clamping, skeleton/error/empty states, and card selection behavior.
- [ ] Update Atlas tests to target the extracted hook or components where direct coverage is clearer; all existing user-visible expectations remain.
- [ ] No changes to `atlasQueries.ts` query results or Atlas fixed query limits.

### US-006: Split App orchestration and shell presentation

**Description:** As a maintainer, I want App.tsx reduced to composition by moving hydration, query execution, theme, and shell sections into focused hooks and components.

**Acceptance Criteria:**
- [ ] Extract seed loading/hydration status/progress/error behavior into a hydration hook.
- [ ] Extract active-query execution, query UI reducer, hub selection, pathway result state, and elapsed timing into a query-runner hook.
- [ ] Extract theme load/persist behavior and the workspace heading plus hydration error overlay into focused modules.
- [ ] `frontend/src/App.tsx` is at most 220 lines.
- [ ] Preserve default landing behavior, active-query reruns, hub selection, layout pinning, Atlas/Canvas switching, sidebar wiring, MCP widget compatibility, and all current props.
- [ ] Add unit tests for extracted hydration/query/theme hooks using mocks, including stale hydration, query success/failure, pathway state, and theme persistence.
- [ ] Existing App-dependent component tests and MCP widget tests pass.

### US-007: Split App.css into feature stylesheets

**Description:** As a maintainer, I want frontend styles organized by feature so that changes are local and cascade order is explicit.

**Acceptance Criteria:**
- [ ] Replace the monolithic `frontend/src/App.css` with feature stylesheets under `frontend/src/styles/`, covering shell/top-nav, sidebar/browse/pathway, canvas/graph, inspector, Atlas, and loading/overlay styles.
- [ ] Provide a small aggregator stylesheet or explicit imports that preserve the current cascade order and responsive breakpoints.
- [ ] Update `App.tsx` and `mcp-widget.tsx` to import the shared style entry point so standalone and widget styling remain equivalent.
- [ ] Remove duplicated selectors, repeated focus/disabled rules, and declarations made obsolete by component extraction.
- [ ] No raw color values are introduced for UI chrome; continue using existing Needle theme tokens.
- [ ] Add a static test or build guard that confirms the style entry imports every feature stylesheet and that `App.css` is either removed or reduced to an aggregator.
- [ ] `npm run build:mcp` still emits one self-contained widget with equivalent CSS.

### US-008: Document public APIs and complex internals

**Description:** As a frontend contributor, I want concise documentation where APIs and non-obvious behavior need explanation, without noisy comments on self-explanatory code.

**Acceptance Criteria:**
- [ ] Add meaningful JSDoc to exported functions, hooks, components, and important exported types in `src/db`, `src/hooks`, `src/graph`, `src/components/inspectorHelpers.ts`, `src/queryPresets.ts`, `src/hydrationTiming.ts`, and `src/types/inspector.ts`.
- [ ] Document complex internal behavior such as Cypher row normalization, request-generation guards, layout/cluster identity requirements, inspector refresh-without-flash, and MCP widget boundary validation.
- [ ] Avoid comments that only restate the next line; use comments to explain invariants, side effects, and why a non-obvious approach exists.
- [ ] Document any intentional omission where a public export is too trivial to benefit from JSDoc.
- [ ] No executable behavior changes.
- [ ] Run a repository check that target public exports have adjacent JSDoc or an explicit trivial-export allowance.

### US-009: Close critical test gaps and consolidate test fixtures

**Description:** As a maintainer, I want critical frontend behavior protected before and after refactoring so future changes can be made confidently.

**Acceptance Criteria:**
- [ ] Add tests covering the extracted App hydration/query hooks and the top-level ready/error/loading transitions that can be tested without real WASM.
- [ ] Add `LoadingOverlay` tests for stage text, percentage, and error/retry presentation where applicable.
- [ ] Add InspectorDrawer presentation tests for properties, badges, prevalence rows, tab switching, empty breakdown, and expand action.
- [ ] Add GraphCanvas interaction tests for selection callbacks, fit/zoom/clear actions, notices, and layout control behavior beyond the existing layout-options suite.
- [ ] Ensure component tests use the shared test utilities and avoid copy-pasted graph/expansion fakes.
- [ ] No existing test coverage is removed, skipped, or weakened to accommodate refactoring.
- [ ] No coverage threshold or browser-automation dependency is introduced.

### US-010: Apply UX consistency fixes and complete final verification

**Description:** As a user, I want the cleaned-up frontend to remain visually consistent, accessible, and behaviorally identical except for small correctness improvements.

**Acceptance Criteria:**
- [ ] Audit interactive controls and fix only consistency/accessibility issues: accessible names, focus-visible indicators, disabled states, button semantics, labels, and loading/empty/error copy consistency.
- [ ] Do not introduce new flows, change navigation structure, reorder primary controls, or redesign layouts.
- [ ] Confirm light and dark theme behavior for shell, sidebar modes, canvas controls, inspector, Atlas, and pathway/browse states.
- [ ] Confirm 320 px and desktop layouts have no horizontal overflow or inaccessible controls.
- [ ] Manually verify: default landing view, preset switching, search, Canvas layout switching, hierarchy guardrail, max-node expansion, Browse selection, Pathway finder, Inspector details/prevalence, Atlas pagination/card handoff, and the MCP widget.
- [ ] Record the manual verification result in the story notes.
- [ ] Final bundle output remains within existing budgets and the MCP widget remains one self-contained HTML file.

## Functional Requirements

- FR-1: Query parameter generation must have one implementation and must still send only `priorityOnly`, `minPrevalence`, and `includeStrictVariants`.
- FR-2: Sorting behavior must remain deterministic and case-insensitive with name then ID tie-breaks.
- FR-3: Shared async loading must ignore stale responses and post-unmount completions.
- FR-4: `App`, `InspectorDrawer`, `AtlasView`, and `GraphCanvas` must each be at most 250 lines; `App` targets 220.
- FR-5: Extracted components and hooks must preserve existing public props, callbacks, class names, accessibility labels, and query semantics.
- FR-6: The CSS entry point must load feature styles in a stable cascade order and must not introduce raw UI colors.
- FR-7: Public frontend APIs and complex internal invariants must have concise JSDoc where they aid understanding.
- FR-8: Critical App, GraphCanvas, InspectorDrawer, and LoadingOverlay behavior must have direct tests.
- FR-9: Visible changes are limited to consistency and accessibility fixes; no product-flow changes are permitted.
- FR-10: The standalone app and MCP widget must share the same refactored components/styles and continue to build successfully.

## Non-Goals

- Splitting `ExplorerSidebar.tsx` or `mcp-widget.tsx`; they remain intact unless a minimal import/test update is required.
- Converting to CSS Modules, Tailwind, or a new styling framework.
- Adding new frontend features, routes, controls, persistence, or data visualizations.
- Changing query results, Cypher, ETL, Python, MCP server behavior, seed data, or API contracts.
- Changing default landing behavior, filter defaults, layout defaults, or Atlas/MCP query limits.
- Adding Playwright, Cypress, visual-regression snapshots, coverage thresholds, or new runtime dependencies.
- Rewriting the whole test suite or chasing a global line-coverage number.
- Commenting every trivial function; JSDoc should explain APIs and non-obvious behavior only.
- Broad UI redesign or large visual restyling.

## Technical Considerations

- Preserve import order when splitting CSS to avoid accidental cascade changes.
- Keep `InspectorLoaders`, `GraphCanvasProps`, `AtlasViewProps`, and MCP widget integration contracts stable.
- Prefer extracting stateful hooks and presentational components over introducing a generic abstraction that hides behavior.
- Avoid over-abstracting `AtlasView` pagination; its keyed page-clamp behavior is intentionally specialized.
- Test utilities must remain test-only and must not enter production bundles.
- The MCP widget imports shared `GraphCanvas`, `InspectorDrawer`, and CSS; any moved module must update both consumers.
- Preserve `React 19`, Vite 8, Vitest 5, Needle, NVL, and current TypeScript strictness.
- Keep comments focused on invariants, race conditions, generated Cypher, and boundary validation.

## Success Metrics

- The four target components are at or below 250 lines, with `App.tsx` at or below 220.
- `App.css` is removed or reduced to a small aggregator, with feature styles split by concern.
- Duplicate query-parameter, sorting, async-loading, and test-helper implementations are eliminated or explicitly justified.
- Exported frontend APIs and complex internals have concise JSDoc.
- Critical test gaps for App hooks, GraphCanvas, InspectorDrawer, and LoadingOverlay are covered.
- All frontend tests pass with no skipped or deleted coverage.
- Standalone build, MCP widget build, budgets, and smoke preview pass.
- Manual verification confirms no unintended visual or behavior regressions.

## Open Questions

- None blocking. Future cleanup could split `ExplorerSidebar.tsx` and `mcp-widget.tsx`, but they are deliberately excluded from this epic.
