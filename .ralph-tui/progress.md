# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*
- Keep native Relate node/relationship statements and gene-model flattening in `etl/relate_schema.py`; import them from both persistent builders and verification tooling instead of duplicating Cypher.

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
