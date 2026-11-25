# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*
- Keep native Relate node/relationship statements and gene-model flattening in `etl/relate_schema.py`; import them from both persistent builders and verification tooling instead of duplicating Cypher.
- Keep shared UI independent of Relate by declaring loader/fetcher interfaces under `frontend/src/types`, injecting them at the app composition root, and enforcing component boundaries with `no-restricted-imports` plus `allowTypeImports: true`.
- For single-file NVL builds, set `publicDir: false` and transform `workerFactory.mjs` to NVL's synchronous fallback; `disableWebWorkers` alone does not stop Vite from emitting `HierarchicalLayout.worker` or copying public seed assets.
- Native `relate-db` nodes/relationships expose internal ids, labels, types and endpoints as attributes even though their property mappings omit those fields; normalize attributes before generic mappings. Relate also omits null-valued properties, so restore the known `HARBORS` prevalence keys with `None` at the wire boundary rather than coercing them.
- With `mcp==2.3.0`, use `MCPServer` (not the removed `FastMCP`) and return `CallToolResult` directly when Markdown and `structuredContent` need different shapes. `mcp.client._memory.InMemoryTransport` plus `ClientSession` exercises the real protocol without stdio subprocesses; register the HTML through `Apps` and tool `_meta.ui` values through `server.tool(meta=...)`.
- Keep the MCP CI job self-contained: cache and install `mcp/requirements.txt`, explicitly run the Relate builder test beside `mcp/`, and let MCP tests supply synthetic databases and stub widget HTML instead of sharing frontend artifacts.

---

## 2026-11-26 - US-001
- Implemented the persistent `amr.rl` CLI with batched ETL-007 ingestion, atomic temp-file replacement, overwrite protection, `--force` rebuilds, actionable dependency/input errors, and count reporting.
- Extracted the shared Relate statements, count mappings, and gene-row flattening into `etl/relate_schema.py`; preserved verifier behavior.
- Added real `relate-db==1.2.0` integration coverage for fixture counts, KPC-2 prevalence, read-only write rejection, overwrite protection, and stale-node removal on forced rebuilds. Documented the workflow and ignored `etl/output/`.
- Files changed: `.gitignore`, `etl/README.md`, `etl/build_relate_db.py`, `etl/relate_schema.py`, `etl/verify_with_relate.py`, `etl/tests/test_build_relate_db.py`, `.ralph-tui/progress.md`.
- **Learnings:**
  - `relate.connect(path)` returns a context-managed connection; `read_only=True` reopens the self-contained file and raises `relate.Error` on `CREATE`.
  - Building a fresh `<output>.tmp.rl`, closing it, and then calling `os.replace` prevents stale graph data and leaves the previous output intact on ingestion failure.
  - The repository pytest `pythonpath = ["etl"]` supports direct shared-module imports in both scripts and tests.
---

## 2026-11-26 - US-002
- Moved inspector result types into `frontend/src/types/inspector.ts`, added the `InspectorLoaders` contract and Relate adapter, and injected inspector loaders and neighborhood expansion at the app composition root.
- Removed runtime Relate query dependencies from `InspectorDrawer` and `useNodeExpansion` while preserving loading, refresh, error, empty, truncation and stale-result behavior. Added a component import boundary that still permits type-only imports.
- Added fake-loader drawer tests and injected-fetcher expansion tests covering arguments, tier-derived limits, merging, truncation, loading, errors and invalidation.
- Files changed: `frontend/eslint.config.js`, `frontend/src/App.tsx`, `frontend/src/components/InspectorDrawer.tsx`, `frontend/src/components/__tests__/InspectorDrawer.test.tsx`, `frontend/src/db/inspectorLoaders.ts`, `frontend/src/db/queries.ts`, `frontend/src/hooks/useNodeExpansion.ts`, `frontend/src/hooks/__tests__/useNodeExpansion.test.ts`, `frontend/src/types/inspector.ts`, `.ralph-tui/progress.md`.
- **Learnings:**
  - ESLint's pattern object supports `allowTypeImports: true`, so runtime database imports can be banned without forcing existing type-only re-export consumers to change.
  - Assigning `getNodeDetails` and `getPrevalenceBreakdown` directly to the loader contract preserves their standalone behavior while keeping Relate imports out of shared components.
  - Validation passed: frontend typecheck, lint, 201 tests, build and budgets; ETL compilation and 70 pytest tests.
---

## 2026-11-26 - US-003
- Added the MCP App React entry point with pre-handshake tool-result registration, validated graph hydration, host theme/style integration, hierarchical layout defaults, model-context selection updates, server-tool neighborhood expansion, and snapshot-backed inspector loaders.
- Added the dedicated single-file Vite build, synchronous NVL hierarchical worker transform, strict artifact checker, widget sizing/styles, host-bridge interaction tests, and the shared `GraphQueryResult` type so widget code does not import Relate query modules.
- Files changed: `.gitignore`, `.ralph-tui/progress.md`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/mcp-widget.html`, `frontend/vite.mcp.config.ts`, `frontend/tsconfig.node.json`, `frontend/eslint.config.js`, `frontend/scripts/check-mcp-bundle.mjs`, `frontend/src/mcp-widget.tsx`, `frontend/src/mcp-widget.css`, `frontend/src/mcp/__tests__/mcpWidget.test.tsx`, `frontend/src/types/graphQuery.ts`, `frontend/src/db/queries.ts`, `frontend/src/hooks/useNodeExpansion.ts`.
- **Learnings:**
  - `useApp`'s `onAppCreated` runs before connection and is the safe place to assign `ontoolresult`; stable graph reducer callbacks let that early handler hydrate later renders without a late effect.
  - Vite copies `public/` into every build by default, so the MCP config needs `publicDir: false` to keep `amr_seed.json` out even when no source module imports it.
  - NVL's `new URL('./HierarchicalLayout.worker.js', import.meta.url)` emits a worker chunk despite `disableWebWorkers: true`; replacing only the MCP worker factory with `hierarchicalLayoutFallbackWorker` removes the asset while retaining synchronous layout behavior.
  - Validation passed: frontend typecheck, lint, 205 tests, build, budgets, and `build:mcp`; ETL compilation and 70 pytest tests. The MCP build also passed with `amr_seed.json` temporarily absent and emitted only a 3,879,577-byte HTML file.
---

## 2026-11-26 - US-004
- Implemented the read-only Python AMR query layer with mirrored search, strict-pathway, plasmid, and direct/gene-hub neighborhood Cypher; independent MCP limits and overridable filters; native Relate graph normalization; citation-rich Markdown; and a lexical write/DDL/multi-statement guard with a 1000-row cap.
- Added the `QueryResult` dataclass, path-or-connection read-only execution, complete null-prevalence preservation, valid ARO-only links, stored-unit percentage formatting, empty-result filter reporting, and truncation metadata.
- Added pinned MCP dependencies, a session-reused synthetic read-only fixture database, 15 query/guard/serialization tests, and root pytest discovery for both `etl` and `mcp` without creating `mcp/__init__.py`.
- Files changed: `pyproject.toml`, `mcp/queries.py`, `mcp/requirements.txt`, `mcp/tests/conftest.py`, `mcp/tests/test_queries.py`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Native Relate relationship objects omit properties assigned null; `to_graph_data` restores all 12 known `HARBORS` prevalence fields with `None` for both native values and wire mappings.
  - Native `relate.Path` is neither a mapping nor an iterable; traverse its `.nodes` and `.relationships` explicitly. Native connections also do not expose their mode, so `connect_readonly` marks its connections and unexpected persistent connections are reopened read-only.
  - Relate supports correlated `EXISTS { MATCH ... }`, which allows case-insensitive mechanism search without the row multiplication and incorrect optional-match filtering that would otherwise affect pathway ranking.
  - The 1000-row cap belongs only to ad-hoc `run_readonly_cypher`; internal helpers fetch all rows already bounded by their own pathway/neighborhood limits so mechanism fan-out cannot be silently clipped.
  - The read-only lexer blanks quoted strings, backtick identifiers, line comments and block comments before keyword/semicolon checks; a single trailing semicolon remains valid.
  - Validation passed: Python compilation, 70 ETL tests, 15 MCP tests (85 combined), frontend typecheck, lint, 205 tests, standalone build, MCP build, and budgets.
---

## 2026-11-26 - US-005
- Implemented the stdio-only MCP server with repo-root asset resolution, actionable startup failures, a lifespan-managed native read-only connection, the MCP Apps HTML resource, three model-facing tools, and app-only node expansion metadata.
- Added cited Markdown and widget-compatible structured graph results, explicit filter/limit reporting, text-only entity search, guarded ad-hoc Cypher, unknown-entity/node validation, and consistent tool error results.
- Added in-memory MCP client protocol coverage for tool metadata, resource MIME/body, graph contracts and citations, expansion arguments, search, raw Cypher, failures, and subprocess startup validation; all server tests use a temporary stub widget.
- Files changed: `mcp/server.py`, `mcp/tests/conftest.py`, `mcp/tests/test_server.py`, `.ralph-tui/progress.md`.
- **Learnings:**
  - MCP 2.3.0's `MCPServer` catches `ToolError` into `CallToolResult(isError=True)`, including unknown tools and argument validation, so domain errors should remain anticipated tool failures rather than escaping the session.
  - `Apps.add_html_resource` supplies the exact `text/html;profile=mcp-app` MIME type; UI metadata can still be attached with ordinary `server.tool(meta=...)` decorators while the Apps extension advertises and serves the resource.
  - Async tool bodies keep use of the single native read-only connection on the MCP event loop instead of the SDK's sync worker threads; the server lifespan closes it for both stdio and in-memory sessions.
  - Raw Cypher paths can expose genes without rendering their properties as ordinary node cells, so the server checks normalized graph genes and appends any missing ARO citations.
  - Validation passed: Python compilation, 70 ETL tests, 23 MCP tests (93 combined), frontend typecheck, lint, 205 tests, standalone build, MCP build, budgets, and default stdio startup on EOF.
---

## 2026-11-26 - US-006
- Added an independent Python 3.12 MCP CI job with pip caching, combined ETL/MCP compilation, and explicit Relate builder plus MCP test execution; added the MCP widget build after the standalone frontend build and made deployment wait for the MCP gate.
- Documented MCP prerequisites and setup, generated-asset rebuild/untracked rules, stdio-only/read-only behavior, optional path overrides, Claude Desktop/VS Code/OpenCode host configurations, quality gates, and the manual host/widget verification checklist.
- Files changed: `.github/workflows/ci.yml`, `README.md`, `.ralph-tui/progress.md`.
- **Learnings:**
  - OpenCode V2 local MCP configuration belongs under `mcp.servers`, using `type: "local"`, a `command` array, and `environment`; Claude Desktop and VS Code instead use their respective `mcpServers`/`servers` and `args`/`env` shapes.
  - The exact CI selection `python3 -m pytest etl/tests/test_build_relate_db.py mcp/ -q` runs 24 tests without skips and needs no generated database, seed, widget bundle, or cross-job artifact.
  - Validation passed: Python compilation, 70 ETL tests, 23 MCP tests, the exact 24-test CI selection, frontend typecheck, lint, 205 tests, standalone build, MCP build and artifact assertions, and budgets.
---
