# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*
- Keep native Relate node/relationship statements and gene-model flattening in `etl/relate_schema.py`; import them from both persistent builders and verification tooling instead of duplicating Cypher.
- Keep shared UI independent of Relate by declaring loader/fetcher interfaces under `frontend/src/types`, injecting them at the app composition root, and enforcing component boundaries with `no-restricted-imports` plus `allowTypeImports: true`.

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
