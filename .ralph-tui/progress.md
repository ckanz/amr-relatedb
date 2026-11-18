# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

* ETL parsing functions return deterministic dictionaries of collections; nodes sort by `id`, edges by `from`/`to`, and duplicate edges are accumulated in sets.
* `BuildError` subclasses `ValueError` and reports source accessions, columns, or colliding values so CLI stories can surface parser failures directly.
* `parse_prevalence()` returns `pathogens`, `harbors`, `modelTypes`, and `skippedPrevalenceAccessions`; `NCBI_COLUMNS` defines the canonical Chromosome, Plasmid, WGS, Genomic Island order used for maximum-source tie breaking.
* `build_seed()` joins parser output and `version.json`, while `validate_references()` checks typed edge endpoints before `serialize_seed()` produces compact deterministic JSON.
* End-to-end CLI tests copy fixtures into an isolated raw-data directory and invoke the script with `sys.executable`; fidelity assertions independently re-read TSV inputs with `csv` rather than relying on parser constants or helpers.

---

## [2026-11-18] - ETL-002
- Implemented lossless `aro_index.tsv` parsing into genes, drug classes, mechanisms, and deduplicated relationship collections.
- Added deterministic IDs, numeric model ordering, gene-level conflict checks, semicolon token normalization, and slug-collision detection.
- Added an eight-row synthetic ARO fixture and tests covering all parser acceptance criteria.
- Files changed: `etl/build_amr_seed.py`, `etl/tests/test_build_amr_seed.py`, `etl/tests/fixtures/aro_index.tsv`, `.ralph-tui/progress.md`.
- **Learnings:**
  - `parse_aro_index()` returns `genes`, `drugClasses`, `mechanisms`, `confersResistance`, and `usesMechanism`, ready for the later prevalence join.
  - The environment provides `python3` but not `python`; `python3 -m py_compile etl/*.py` and `python3 -m pytest etl/ -q` pass with 22 tests.
---

## [2026-11-18] - ETL-003
- Implemented lossless prevalence parsing into case-merged pathogen nodes and combined `perfect`/`perfect_strict` HARBORS edges with all 14 fields.
- Added null-safe NCBI parsing, deterministic maximum/source selection, model-type collection, duplicate and conflict validation, priority and gene counts, unknown-accession reporting, and deterministic collection ordering.
- Added a synthetic prevalence fixture and tests covering every parsing rule, warnings, KPC-2 field values, slug collisions, and model-type joins.
- Files changed: `etl/build_amr_seed.py`, `etl/tests/test_build_amr_seed.py`, `etl/tests/fixtures/card_prevalence.txt`, `.ralph-tui/progress.md`.
- **Learnings:**
  - `modelTypes` is keyed by trimmed source `Model ID`, allowing ETL-004 to fill gene models without coupling the prevalence parser to ARO parser output.
  - Maximum ties retain the first entry in `NCBI_COLUMNS`; missing criteria use explicit null fields while invalid numeric cells are excluded from the maximum and counted in one per-file warning.
  - `python3 -m py_compile etl/*.py` and `python3 -m pytest etl/ -q` pass with 34 tests.
---

## [2026-11-18] - ETL-004
- Implemented the full seed-build CLI with version metadata, prevalence model-type joins, unfiltered collections, deterministic compact serialization, typed dangling-reference checks, a 10 MB limit, and summary/size reporting.
- Added synthetic-fixture tests for orphan retention, priority flags, gene counts, metadata, every edge endpoint, repeatable byte-identical output, CLI reporting, and oversize rejection.
- Files changed: `etl/build_amr_seed.py`, `etl/tests/test_build_amr_seed.py`, `.ralph-tui/progress.md`.
- **Learnings:**
  - `build_seed()` copies only the three source-controlled version fields into metadata and derives all counts after joining, keeping output independent of wall-clock time.
  - `validate_references()` validates against the node collection appropriate to each edge endpoint and raises `BuildError` before any output is written.
  - `python3 -m py_compile etl/*.py` and `python3 -m pytest etl/ -q` pass with 44 tests.
---

## [2026-11-18] - ETL-005
- Added offline end-to-end subprocess tests for the complete seed-build CLI using isolated fixture inputs and a fixture `version.json`.
- Added exact schema/key-set and typed-reference validation, independent CSV-based entity/prevalence fidelity checks, byte-identical rebuild verification, and missing-input failure tests.
- Files changed: `etl/tests/test_end_to_end.py`, `etl/tests/fixtures/version.json`, `.ralph-tui/progress.md`.
- **Learnings:**
  - The CLI reports missing input filenames through its existing `OSError` handling, so no production-code changes were needed.
  - The independent fidelity reference must ignore unknown-accession pairs and treat empty or non-numeric NCBI cells as null, matching the lossless schema rules.
  - `python3 -m py_compile etl/*.py` and `python3 -m pytest etl/ -q` pass with 50 tests.
---

