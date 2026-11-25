# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*
- Keep native Relate node/relationship statements and gene-model flattening in `etl/relate_schema.py`; import them from both persistent builders and verification tooling instead of duplicating Cypher.
- Keep shared UI independent of Relate by declaring loader/fetcher interfaces under `frontend/src/types`, injecting them at the app composition root, and enforcing component boundaries with `no-restricted-imports` plus `allowTypeImports: true`.
- For single-file NVL builds, set `publicDir: false` and transform `workerFactory.mjs` to NVL's synchronous fallback; `disableWebWorkers` alone does not stop Vite from emitting `HierarchicalLayout.worker` or copying public seed assets.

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
