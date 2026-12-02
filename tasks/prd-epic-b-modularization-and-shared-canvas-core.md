# PRD: Epic B — Codebase Modularization, Canvas Fix & Shared Web/MCP Core

## Overview

Across multiple feature epics, several backend/ETL modules have grown into large multi-responsibility files (`mcp/queries.py` at 996 lines, `mcp/server.py` at 476 lines, `etl/build_amr_seed.py` at 511 lines), Cypher filter expressions are duplicated across three frontend query modules, and `GraphCanvas.tsx` introduced an experimental dual-panel split with real defects (sharing a single `nvlRef` across two NVL instances, recreating `nvlOptions` un-memoized on every render, and filtering on `'CONFERS_RESISTANCE'` instead of `'CONFERS_RESISTANCE_TO'`).

This epic cleans up those modules, removes the broken dual-panel split, consolidates duplicated Cypher helpers, splits `ExplorerSidebar.tsx` and `mcp-widget.tsx`, and establishes a **single shared `<GraphWorkspace />` component** used by both `App.tsx` and `mcp-widget.tsx`. With that shared core in place, Epic C's pathogen-centric UX, pinned anchor layouts, force-directed clustering, and relationship-layer toggles will automatically ship to both the Web Explorer and the MCP App Widget.

## Goals

- Split `mcp/queries.py` (996 lines) into focused modules (`cypher_guard.py`, `wire.py`, `formatting.py`, `queries.py`) of ~300 lines or fewer while preserving existing public imports for tests and `mcp/server.py`.
- Slim `mcp/server.py` by consolidating Markdown formatting and inspector snapshot assembly into dedicated helper modules.
- Split `etl/build_amr_seed.py` (511 lines) into modular ARO and prevalence parsers while keeping `build_amr_seed.py` CLI and public function exports intact.
- Consolidate repeated Cypher prevalence/filter expressions across `frontend/src/db/queries.ts`, `atlasQueries.ts`, and `browseQueries.ts`.
- Remove the broken `graph-nvl-dual-panel` split from `GraphCanvas.tsx`, restore a single clean `InteractiveNvlWrapper` instance, and preserve `nvlOptions` memoization identity.
- Split `ExplorerSidebar.tsx` (318 lines) and `mcp-widget.tsx` (320 lines), and extract a shared `<GraphWorkspace />` component rendered by both `App.tsx` and `McpWidget`.

## Non-Goals

- Changing domain query semantics, filter defaults, or schema labels/types.
- Introducing the new Pathogen-Centric UX, node pinning, or relationship toggles (scheduled for Epic C on top of this shared foundation).

## Important Codebase Constraint

- **`frontend/src/publicDocumentation.test.ts` enforces JSDoc** on every exported statement in `frontend/src/db/`, `frontend/src/hooks/`, and `frontend/src/graph/` (unless marked with `// doc:allow-trivial -- <reason>`). Every new or refactored export in those directories **must** include concise JSDoc.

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

---

## User Stories

### US-001: Modularize `mcp/queries.py` and `mcp/server.py`

**Description:** As a maintainer of the MCP server, I want read-only Cypher lexing, wire normalization, Markdown citation formatting, and server wiring separated into focused modules so changes in Epic C are easy to reason about and test.

**Acceptance Criteria:**
- [ ] Extract `mcp/cypher_guard.py` containing `ReadOnlyQueryError`, `READONLY_ROW_CAP`, `connect_readonly`, `_lex_readonly`, `_execute_readonly`, and `run_readonly_cypher`.
- [ ] Extract `mcp/wire.py` containing Relate record field access and `to_graph_data` (`_field`, `_wire_node`, `_wire_relationship`, `to_graph_data`).
- [ ] Extract `mcp/formatting.py` containing CARD ARO link generation and all Markdown formatters currently split across `mcp/queries.py` (`_gene_link`, `_filter_summary`, `_pathway_markdown`, `_neighborhood_markdown`, `_markdown_value`) and `mcp/server.py` (`_with_gene_citations`, `_markdown_cell`, `_search_markdown`).
- [ ] Keep `mcp/queries.py` focused on shared Cypher filter expressions and domain query functions (`search_amr_entities`, `get_resistance_pathway`, `expand_node_neighbors`, `get_node_details`, `get_prevalence_breakdown`), re-exporting `QueryResult`, `ReadOnlyQueryError`, `connect_readonly`, `to_graph_data`, and `run_readonly_cypher` so existing callers and `mcp/tests/test_queries.py` continue to work without breaking imports.
- [ ] Extract inspector snapshot assembly (`_inspector_snapshots`, `_find_node`, `_require_entity`) from `mcp/server.py` into `mcp/snapshots.py` (or `mcp/queries.py`), reducing `mcp/server.py` to clean MCP tool/resource registration and CLI startup.
- [ ] All existing tests in `mcp/tests/` pass without weakening assertions, plus add focused unit tests if any extracted helper lacked direct coverage.

### US-002: Modularize `etl/build_amr_seed.py` parsers

**Description:** As a maintainer of the ETL pipeline, I want ARO TSV parsing and CARD prevalence parsing separated from seed assembly and CLI handling so each stage stays small and readable.

**Acceptance Criteria:**
- [ ] Extract `etl/aro_parser.py` for ARO index parsing and normalization (`ARO_INDEX_COLUMNS`, `GENE_LEVEL_COLUMNS`, `slug`, `parse_aro_index`, and supporting helpers).
- [ ] Extract `etl/prevalence_parser.py` for prevalence TSV parsing (`parse_prevalence`, criteria field builders, and NCBI percentage parsers).
- [ ] Keep `etl/build_amr_seed.py` (~200 lines or fewer) responsible for `build_seed`, `validate_references`, `serialize_seed`, `main`, and re-exporting `BuildError`, `slug`, `parse_aro_index`, and `parse_prevalence` so `etl/tests/test_build_amr_seed.py` passes unchanged.
- [ ] Verify byte-identical seed determinism tests and all `pytest etl/ -q` tests pass.

### US-003: Consolidate duplicated frontend Cypher fragments (`frontend/src/db/`)

**Description:** As a frontend developer, I want shared Cypher prevalence, plasmid, and labeled-node lookup helpers defined in one module so `queries.ts`, `atlasQueries.ts`, and `browseQueries.ts` cannot drift.

**Acceptance Criteria:**
- [ ] Create `frontend/src/db/cypherFragments.ts` (with complete JSDoc on every export to satisfy `publicDocumentation.test.ts`) exporting:
  - `LABELED_NODE_MATCH` (safe label-keyed `MATCH (n:<Label> {id: $id})` map)
  - `activePrevalenceExpr(relAlias: string): string`
  - `activePlasmidPctExpr(relAlias: string): string`
  - `harborsWhereClause(relAlias: string, pathogenAlias: string): string`
  - `fetchHubNodeGraph(nodeId: string, label: NodeLabel): Promise<{ data: GraphData; elapsedMs: number }>` (replacing duplicate `getHubGraph` in `atlasQueries.ts` and `getHubNode` in `browseQueries.ts`, preserving exact error message prefixes or updating callers consistently so existing unit tests pass).
- [ ] Refactor `frontend/src/db/queries.ts`, `frontend/src/db/atlasQueries.ts`, and `frontend/src/db/browseQueries.ts` to use `cypherFragments.ts` instead of repeating inline `CASE WHEN $includeStrictVariants ...` strings.
- [ ] Add `frontend/src/db/__tests__/cypherFragments.test.ts` testing generated Cypher expressions and `fetchHubNodeGraph`.
- [ ] Verify `publicDocumentation.test.ts` and all `src/db/__tests__/*.test.ts` suites pass.

### US-004: Remove broken dual-panel split and fix `GraphCanvas` / `useGraphLayout` stability

**Description:** As a user exploring the Canvas tab or MCP widget, I want a single reliable NVL canvas that renders all relationship types (`HARBORS`, `CONFERS_RESISTANCE_TO`, `USES_MECHANISM`) with stable memoized NVL options.

**Acceptance Criteria:**
- [ ] In `frontend/src/components/GraphCanvas.tsx`, remove the `graph-nvl-dual-panel` split (`harbors-panel` / `non-harbors-panel`, shared duplicate `nvlRef`, and the broken `'CONFERS_RESISTANCE'` filter) so `GraphCanvas` always renders a single `InteractiveNvlWrapper` with all mapped relationships (`Array.from(relationships.values(), (rel) => toNvlRelationship(rel, filters))`).
- [ ] Remove unused `.graph-nvl-dual-panel`, `.harbors-panel`, and `.non-harbors-panel` rules from `frontend/src/styles/canvas.css` (and `responsive.css` if present).
- [ ] Fix `nvlOptions` in `GraphCanvas.tsx` so it uses the memoized `nvlOptions` returned directly from `useGraphLayout` instead of creating a fresh `{ ...baseNvlOptions, renderer }` object literal on every render.
- [ ] Reconcile `useGraphLayout.ts` renderer logic and JSDoc so code, comments, and `GraphCanvas.layout.test.tsx` agree on when `'canvas'` vs `'webgl'` is active (ensuring captions are visible at default zoom or under `CANVAS_NODE_LIMIT`).
- [ ] Update `GraphCanvas.layout.test.tsx` to assert single-canvas rendering of `HARBORS`, `CONFERS_RESISTANCE_TO`, and `USES_MECHANISM` edges together and stable `nvlOptions` object identity across unrelated re-renders.

### US-005: Split `ExplorerSidebar`, extract MCP validation, and unify `<GraphWorkspace />`

**Description:** As a developer building Epic C next, I want `App.tsx` and `mcp-widget.tsx` to render the exact same `<GraphWorkspace />` component and want `ExplorerSidebar` and MCP payload validation cleanly modularized.

**Acceptance Criteria:**
- [ ] Extract `frontend/src/components/sidebar/PresetList.tsx` and `frontend/src/components/sidebar/SidebarRefineSection.tsx` from `frontend/src/components/ExplorerSidebar.tsx`, reducing `ExplorerSidebar.tsx` to clean top-level sidebar composition (~150 lines or fewer).
- [ ] Extract iframe boundary payload parsers (`WidgetStructuredContent`, `parseToolResult`, `parseGraph`, `parseFilters`, `isNodeDetails`, `isPrevalenceBreakdown`, `toolErrorMessage`) from `frontend/src/mcp-widget.tsx` into `frontend/src/mcp/payloadValidation.ts` with dedicated unit tests in `frontend/src/mcp/__tests__/payloadValidation.test.ts`.
- [ ] Create `frontend/src/components/GraphWorkspace.tsx` encapsulating the shared `.app-canvas-region` composition (`GraphCanvas` + `InspectorDrawer`) with a clean, data-source-agnostic props interface (`filters`, `isReady`, `graphState`, `expansion`, `loaders`, `layout`, `onLayoutChange`, `displayOptions`, `onDisplayOptionsChange`, `emptyStateDescription`).
- [ ] Refactor both `frontend/src/App.tsx` and `frontend/src/mcp-widget.tsx` to render `<GraphWorkspace />` (updating `McpWidget` so `displayOptions` uses stateful `useState` wired to `onDisplayOptionsChange`, matching `App.tsx`).
- [ ] Run all Quality Gates (`typecheck`, `lint`, `test`, `build`, `build:mcp`, `budgets`, `smoke:preview`) and verify zero regressions across both standalone and MCP bundles.
