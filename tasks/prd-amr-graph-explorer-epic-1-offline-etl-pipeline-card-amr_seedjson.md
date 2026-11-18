# PRD: AMR Graph Explorer — Epic 1: Offline ETL Pipeline (CARD → amr_seed.json)

## Overview
Build the offline Python ETL pipeline that transforms raw data from the Comprehensive Antibiotic Resistance Database (CARD) into a **lossless** JSON graph payload (`frontend/public/data/amr_seed.json`). This payload later hydrates an in-browser Relate WASM Cypher engine (Epic 2). All filtering (priority pathogens, prevalence thresholds, perfect vs. strict-variant hits) happens later at query time, in Cypher.

This epic covers: downloading and extracting the CARD archives; parsing the ARO index and the prevalence table without discarding any catalog entries or prevalence values; normalizing multi-value fields into entities; assigning deterministic IDs; validating the output; and committing a real generated `amr_seed.json` for Epic 2.

**Data-fidelity principle:** the seed is an accurate representation of the source. Every ARO accession, drug class, mechanism, pathogen, and (pathogen, gene) prevalence pair from the source files is emitted. Text values are kept verbatim (only trimmed of surrounding whitespace). Prevalence numbers are kept as they appear in the source, for both `Criteria` values. Only sequence-level fields are dropped: `Model Sequence ID`, `Protein Accession`, and `DNA Accession` from `aro_index.tsv`. From the prevalence table, the columns `Name` and `ARO Categories` duplicate `aro_index.tsv` data and are not re-emitted. Lowercasing and slugging are used **only** to build IDs and match duplicates, never to change displayed values.

This is Epic 1 of 3. Run order: Epic 1 (`tasks/prd-epic-1.json`) → Epic 2 (`tasks/prd-epic-2.json`) → Epic 3 (`tasks/prd-epic-3.json`).

## Goals
- Produce a deterministic, lossless `amr_seed.json` from real CARD data (expected ~6.5 MB raw, ~400 KB gzipped; hard limit 10 MB)
- Normalize semicolon-delimited CARD fields into distinct `:DrugClass` and `:Mechanism` entities
- Use prefixed deterministic IDs (`path_`, `gene_`, `drug_`, `mech_`)
- Tag the nine clinical priority pathogens with `isPriority` instead of dropping the other species
- Keep both `perfect` and `perfect_strict` prevalence, including all four NCBI columns for each, on a single HARBORS edge per (pathogen, gene) pair
- Validate behavior with pytest tests that run without network access or real CARD data (synthetic fixtures)

## Quality Gates

These commands must pass for every user story (run from the repository root):
- `python -m py_compile etl/*.py` — syntax check of all ETL scripts
- `pytest etl/ -q` — ETL tests using synthetic fixtures (no network, no real CARD data)

Rules for the gates:
- Every story adds or extends pytest tests for the behavior it introduces; never leave the test suite empty (pytest exits non-zero when no tests are collected).
- `pytest` is the only dev dependency and is listed in `etl/requirements-dev.txt`. `build_amr_seed.py` and `fetch_card.py` use only the Python standard library.
- No browser checks and no frontend gates in this epic.

## Verified Data Facts (CARD v4.0.2, checked 2026-11-18)
Use these facts instead of guessing; re-confirm column names against the real files in ETL-006.
- Download page: `https://card.mcmaster.ca/download`. No click-through agreement is required for direct file URLs.
- Data archive: `https://card.mcmaster.ca/download/0/broadstreet-v{VERSION}.tar.bz2` (~4.6 MB). Contains `aro_index.tsv`: 6,445 rows, **6,440 unique ARO accessions**.
- `aro_index.tsv` columns: `ARO Accession`, `CVTERM ID`, `Model Sequence ID`, `Model ID`, `Model Name`, `ARO Name`, `Protein Accession`, `DNA Accession`, `AMR Gene Family`, `Drug Class`, `Resistance Mechanism`, `CARD Short Name`.
  - `Drug Class` and `Resistance Mechanism` are `;`-separated with no spaces. Some values end with a trailing `;`, which produces an empty token to drop.
  - Real data: **48 distinct drug classes** and **8 mechanisms**, with no slug collisions. Two drug class names contain capitals (`streptogramin A antibiotic`, `streptogramin B antibiotic`); keep them verbatim.
  - 5 accessions appear on 2 rows each (`ARO:3002118`, `ARO:3003170`, `ARO:3003900`, `ARO:3003893`, `ARO:3000506`). Their rows differ **only** in `Model ID`, `Model Name`, and sequence fields; all gene-level columns are identical.
  - Distinct edges: 13,363 gene→drug-class and 6,503 gene→mechanism.
- Prevalence archive: `https://card.mcmaster.ca/download/6/prevalence-v{VERSION}.tar.bz2`. Note the path segment `/6/`, not `/0/`. **It is ~1.8 GB.** The only file needed is `card_prevalence.txt.gz` (~240 KB), which appears near the start of the tar stream. Archive member names are prefixed with `./` (e.g., `./card_prevalence.txt.gz`).
- `card_prevalence.txt` (tab-separated, gzipped) columns: `ARO Accession`, `Name`, `Model ID`, `Model Type`, `Pathogen`, `NCBI Plasmid`, `NCBI WGS`, `NCBI Chromosome`, `NCBI Genomic Island`, `Criteria`, `ARO Categories`.
  - 20,041 rows across **413 pathogens**, with no case-variant duplicates in real data.
  - `Criteria` ∈ {`perfect`, `perfect_strict`}, with at most one row per (pathogen, accession, criteria).
  - There are **13,255 distinct (pathogen, accession) pairs**. 6,786 of them have both criteria and 6,469 have **only** `perfect_strict`; none has only `perfect`. When both exist, the `perfect_strict` value is never lower than `perfect` in any column, and 2,206 pairs differ.
  - The four `NCBI *` columns are percentages (e.g., `12.38`), and all cells are numeric in v4.0.2.
  - 2 accessions (`ARO:3004292`, `ARO:3004818`) appear in prevalence but not in `aro_index.tsv`. Their 3 pairs cannot be attached to a gene, so the result is 13,252 HARBORS edges.
  - Every prevalence `Model ID` exists in `aro_index.tsv` for the same accession, and each model has exactly one `Model Type` (`protein homolog model`, `protein variant model`, `rRNA gene variant model`, or `protein overexpression model`).
  - 3,729 ARO accessions have no prevalence rows at all; they are still emitted as genes.
- All nine priority pathogens appear verbatim in the `Pathogen` column.
- Spot-check: `KPC-2` is `ARO:3002312` (family `KPC beta-lactamase`; drug classes `carbapenem;cephalosporin;monobactam;penicillin beta-lactam`).
  - Klebsiella pneumoniae, `perfect`: Chromosome 0.65, Plasmid 5.66, WGS 12.38, Genomic Island 0.
  - Klebsiella pneumoniae, `perfect_strict`: Chromosome 0.65, Plasmid 5.68, WGS 12.41, Genomic Island 0.
  - Escherichia coli, `perfect`: Plasmid 0.4, WGS 0.4.
- A prototype of this schema on real v4.0.2 data serialized to ~6.5 MB compact JSON (~400 KB gzipped).

## Output Schema (contract for Epic 2)
`frontend/public/data/amr_seed.json` must have exactly these top-level keys:
- `metadata`: `{ cardVersion, prevalenceVersion, retrievedAt, priorityPathogens, counts, skippedPrevalenceAccessions }`
  - `counts` maps each collection name to its length.
  - `skippedPrevalenceAccessions` is the sorted list of prevalence accessions not found in `aro_index.tsv`, so nothing is dropped silently.
- `pathogens`: `[{ id, name, isPriority, geneCount }]`
  - All pathogens from the prevalence table.
  - `isPriority` is `true` for the nine `PRIORITY_PATHOGENS`.
  - `geneCount` = number of HARBORS edges from this pathogen (either criteria).
- `genes`: `[{ id, aroAccession, name, geneFamily, cvtermId, shortName, models }]`
  - One per unique ARO accession in `aro_index.tsv`.
  - `name` = `ARO Name`, `geneFamily` = `AMR Gene Family`, `cvtermId` = `CVTERM ID` (string), `shortName` = `CARD Short Name`.
  - `models` = `[{ modelId, modelName, modelType }]` sorted by numeric `modelId`. `modelId` is a string; `modelType` comes from the prevalence table, or `null` if that model has no prevalence rows.
- `drugClasses`: `[{ id, name }]`: every distinct drug class value, with `name` verbatim
- `mechanisms`: `[{ id, name }]`: every distinct resistance mechanism value, with `name` verbatim
- `harbors`: one edge per (pathogen, gene) pair (from pathogen ID to gene ID), with these 14 fields:
  ```
  { from, to,
    perfectPct, perfectSource,
    perfectChromosomePct, perfectPlasmidPct, perfectWgsPct, perfectGenomicIslandPct,
    strictVariantPct, strictVariantSource,
    strictVariantChromosomePct, strictVariantPlasmidPct, strictVariantWgsPct, strictVariantGenomicIslandPct }
  ```
  - `perfect*` fields come from the `Criteria == "perfect"` row, and `strictVariant*` fields from the `Criteria == "perfect_strict"` row.
  - `*Pct` (max) = the maximum of that row's four NCBI columns. `*Source` = the column name holding that maximum, verbatim (e.g., `"NCBI WGS"`), with ties broken in the order Chromosome, Plasmid, WGS, Genomic Island.
  - If a criteria row is missing (e.g., strict-only pairs), all of its fields are JSON `null`. Each key is always present.
  - KPC-2 / K. pneumoniae example (real values):
    ```
    {"from":"path_klebsiella_pneumoniae","to":"gene_aro3002312",
     "perfectPct":12.38,"perfectSource":"NCBI WGS","perfectChromosomePct":0.65,"perfectPlasmidPct":5.66,"perfectWgsPct":12.38,"perfectGenomicIslandPct":0.0,
     "strictVariantPct":12.41,"strictVariantSource":"NCBI WGS","strictVariantChromosomePct":0.65,"strictVariantPlasmidPct":5.68,"strictVariantWgsPct":12.41,"strictVariantGenomicIslandPct":0.0}
    ```
- `confersResistance`: `[{ from, to }]` (from gene ID to drug class ID)
- `usesMechanism`: `[{ from, to }]` (from gene ID to mechanism ID)

ID rules:
- `slug(s)` = lowercase, trim, every run of non-alphanumeric characters → a single `_`, strip leading/trailing `_`
- Pathogen: `path_<slug(name)>` (e.g., `path_klebsiella_pneumoniae`)
- Gene: `gene_aro<digits>` from the ARO accession (e.g., `ARO:3002312` → `gene_aro3002312`)
- Drug class: `drug_<slug(name)>` (e.g., `drug_carbapenem`)
- Mechanism: `mech_<slug(name)>` (e.g., `mech_antibiotic_efflux`)
- If two distinct source values produce the same ID (a slug collision), the build fails with an error naming both values. It never silently merges them.

## User Stories

### ETL-001: ETL scaffolding and CARD download script
**Description:** As a developer, I want an `etl/` package skeleton and a download script that fetches and extracts only the CARD files the ETL needs into `etl/raw_data/` so the pipeline has raw inputs.

**Acceptance Criteria:**
- [ ] `etl/requirements-dev.txt` lists `pytest`; pytest configuration (e.g., root `pyproject.toml` `[tool.pytest.ini_options]` with `pythonpath = ["etl"]` and `testpaths = ["etl"]`) lets tests import ETL modules
- [ ] Root `.gitignore` exists and ignores `etl/raw_data/`, `__pycache__/`, `.pytest_cache/`, `node_modules/`, `dist/`, and `*.rl`
- [ ] `etl/fetch_card.py` (stdlib only: `urllib`, `tarfile`, `gzip`, `argparse`) accepts `--version` and `--prevalence-version` (default: the latest version discovered from the download page HTML; fallback to pinned `4.0.2` if discovery fails)
- [ ] Downloads `download/0/broadstreet-v{V}.tar.bz2` and extracts only `aro_index.tsv` into `etl/raw_data/`
- [ ] Streams `download/6/prevalence-v{V}.tar.bz2` and extracts only `card_prevalence.txt.gz` (decompressed to `etl/raw_data/card_prevalence.txt`), stopping the stream once that member has been extracted instead of downloading the full ~1.8 GB archive
- [ ] Archive members are matched with `os.path.basename(member.name)` (real archives prefix names with `./`, e.g. `./card_prevalence.txt.gz`, and may use a version directory); this applies to both archives
- [ ] The HTTP response for the prevalence archive is closed explicitly with `response.close()` in a `finally` block immediately after the member is extracted (closing the `TarFile` alone does not reliably release the socket), and the code breaks out of the member loop without draining the rest of the stream
- [ ] Writes `etl/raw_data/version.json` with `cardVersion`, `prevalenceVersion`, and `retrievedAt` (UTC ISO date of download)
- [ ] Skips downloads whose outputs already exist unless `--force` is given
- [ ] On any network or extraction failure, prints manual-download instructions (exact URLs and expected file names/locations) to stderr and exits non-zero
- [ ] Offline tests (no network) cover: latest-version discovery from a saved HTML snippet fixture, URL construction for both archives, member extraction from a small synthetic tar.bz2 fixture built in the test whose member names use a `./` prefix and a nested directory, the response object being closed after extraction (mocked response with a `close` spy), and the failure path (mocked network error → non-zero exit with instructions)


### ETL-002: Parse ARO index into genes, drug classes, and mechanisms
**Description:** As a developer, I want `aro_index.tsv` parsed losslessly into `genes`, `drugClasses`, and `mechanisms` collections so every cataloged ARO entry becomes a graph entity with its metadata intact.

**Depends on:** ETL-001

**Acceptance Criteria:**
- [ ] `etl/build_amr_seed.py` exposes a pure function (e.g., `parse_aro_index(path)`) reading the TSV with `csv.DictReader(delimiter="\t")`, UTF-8
- [ ] Every unique `ARO Accession` becomes exactly one gene. No filtering: genes are kept whether or not they have prevalence rows
- [ ] Gene properties as in "Output Schema": `id` (`gene_aro<digits>`), `aroAccession`, `name` (`ARO Name`), `geneFamily` (`AMR Gene Family`), `cvtermId` (`CVTERM ID` as a string), `shortName` (`CARD Short Name`), and `models: [{ modelId, modelName, modelType: null }]`. `modelType` is filled in later from the prevalence table. Values are kept verbatim apart from trimming surrounding whitespace
- [ ] Rows sharing an accession merge into one gene whose `models` list contains one entry per row, sorted by numeric `modelId`. If gene-level columns differ between those rows, the build fails with an error naming the accession and column (real data has no such conflicts)
- [ ] `Drug Class` and `Resistance Mechanism` are split on `;`, whitespace-trimmed, empty tokens dropped, and deduplicated per gene. Display `name` values keep their original casing (e.g., `streptogramin A antibiotic`); lowercasing is used only inside `slug()` for IDs
- [ ] Every distinct drug class and mechanism value becomes a node (`drug_<slug>`, `mech_<slug>`), with no pruning. A slug collision between different source values fails the build
- [ ] `confersResistance` and `usesMechanism` edges `{ from, to }` are emitted and deduplicated
- [ ] Synthetic fixture `etl/tests/fixtures/aro_index.tsv` with real column headers and about 8 rows, including:
  - a duplicated accession whose rows differ only in `Model ID` and `Model Name`
  - a trailing `;`
  - a mixed-case drug class
  - a gene with no prevalence rows in the prevalence fixture
- [ ] Tests cover: one gene per accession, `models` merging and ordering, the conflict error, verbatim names, ID formats, the slug-collision error, and edge deduplication

### ETL-003: Parse prevalence table into pathogens and lossless HARBORS edges
**Description:** As a developer, I want `card_prevalence.txt` parsed into pathogen nodes and one lossless pathogen→gene `harbors` edge per pair, combining the `perfect` and `perfect_strict` rows so no prevalence column is lost.

**Depends on:** ETL-001

**Acceptance Criteria:**
- [ ] Pure function (e.g., `parse_prevalence(path, known_accessions)`) reading the TSV with `csv.DictReader(delimiter="\t")`
- [ ] Rows are grouped by (pathogen ID, accession). Rows of **both** `Criteria` values are used: the `perfect` row fills the `perfect*` fields and the `perfect_strict` row fills the `strictVariant*` fields
  - Any other `Criteria` value fails with an error naming the value
  - A second row with the same (pathogen, accession, criteria) fails with an error naming it; real data has none
- [ ] For each criteria row:
  - the four NCBI columns are stored individually (`*ChromosomePct`, `*PlasmidPct`, `*WgsPct`, `*GenomicIslandPct`) as floats
  - `*Pct` = their maximum
  - `*Source` = the verbatim column name holding the maximum, with ties broken in the order Chromosome, Plasmid, WGS, Genomic Island
- [ ] An empty or non-numeric cell is stored as `null` (not `0`) and excluded from the maximum. One stderr warning is printed per file, giving the count of such cells. If all four cells are null, `*Pct` and `*Source` are `null`
- [ ] When a criteria row is absent for a pair, all of that criteria's fields are present with value `null`
- [ ] Pathogen names are trimmed and the first spelling seen in sorted order is kept verbatim as `name`. Names that differ only in case merge into one node, `path_<slug(name)>`. Every pathogen is emitted, with no filtering
- [ ] `isPriority` is `true` for pathogens whose name matches `PRIORITY_PATHOGENS` case-insensitively, `false` otherwise. `PRIORITY_PATHOGENS` is a module-level constant: Enterococcus faecium, Staphylococcus aureus, Klebsiella pneumoniae, Acinetobacter baumannii, Pseudomonas aeruginosa, Enterobacter cloacae, Escherichia coli, Salmonella enterica, Mycobacterium tuberculosis
- [ ] `geneCount` = number of HARBORS edges from that pathogen
- [ ] `Model Type` values are collected per `Model ID` and used to fill `models[].modelType` on genes. If one model has conflicting `Model Type` values, the build fails with an error naming the model
- [ ] Rows whose accession is absent from the ARO index are not attached to a gene. Their accessions are returned (sorted, deduplicated) for `metadata.skippedPrevalenceAccessions`, and one summary warning goes to stderr
- [ ] Synthetic fixture `etl/tests/fixtures/card_prevalence.txt` with real column headers, including:
  - a pair with both criteria and different values
  - a strict-only pair
  - a case-variant pathogen
  - a non-priority pathogen
  - an unknown accession
  - a non-numeric cell
  - a tie between two columns
- [ ] Tests cover each rule above, including null handling and the KPC-2-style field layout

### ETL-004: Join and emit the lossless amr_seed.json
**Description:** As a developer, I want the joined, unfiltered graph written to `frontend/public/data/amr_seed.json` by a CLI so the frontend gets an accurate copy of the source data and filters it in Cypher.

**Depends on:** ETL-002, ETL-003

**Acceptance Criteria:**
- [ ] `python etl/build_amr_seed.py [--raw-dir etl/raw_data] [--out frontend/public/data/amr_seed.json]` runs the full pipeline. There is no prevalence threshold, no pathogen dropping, and no orphan pruning. `PRIORITY_PATHOGENS` is used only to compute `isPriority`
- [ ] Output has exactly the top-level keys and properties listed in "Output Schema"
  - Collections mirror the inputs one-to-one: genes = unique accessions in `aro_index.tsv`; drug classes and mechanisms = distinct values in `aro_index.tsv`; pathogens = distinct (case-insensitive) pathogens in the prevalence table; harbors = distinct (pathogen, known accession) pairs
  - `metadata.retrievedAt`, `cardVersion`, and `prevalenceVersion` come from `etl/raw_data/version.json` (never the current clock), so identical inputs produce byte-identical output
- [ ] Deterministic serialization: every collection sorted by `id` (edges by `from`, then `to`), `json.dumps(..., sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)`, trailing newline
- [ ] Before writing, the script checks that every edge `from`/`to` references an emitted node. Otherwise it exits non-zero naming the first dangling reference
- [ ] Prints to stdout: node and edge counts per collection, the number of priority pathogens, the number of strict-only HARBORS edges, the number of skipped prevalence accessions, and the output size (raw and gzipped)
- [ ] Exits non-zero if the raw output exceeds **10 MB**
- [ ] Tests on the synthetic fixtures cover: no-filtering behavior (genes without prevalence, non-priority pathogens, and drug classes or mechanisms reached only by those genes are all present), `isPriority`, `geneCount`, `metadata`, dangling-reference detection, and sorted/deterministic output

### ETL-005: End-to-end pipeline tests
**Description:** As a developer, I want end-to-end CLI tests on fixtures so regressions in the full pipeline are caught without real CARD data.

**Depends on:** ETL-004

**Acceptance Criteria:**
- [ ] A test runs `build_amr_seed.py` as a subprocess on a temp raw-data directory built from the fixtures (including a fixture `version.json`). It validates the output against the "Output Schema": exact key sets on every object, ID prefixes, all 14 HARBORS fields present, and no dangling references
- [ ] A **fidelity test** re-reads the fixture TSVs independently with a short `csv`-based reference implementation in the test. It asserts:
  - the output entity sets equal the input sets (accessions, pathogens, drug classes, mechanisms, pairs)
  - every non-empty NCBI value in the input appears unchanged in the matching HARBORS field
- [ ] A test runs the CLI twice on identical inputs and asserts byte-identical output files
- [ ] A test removes each required input in turn (`aro_index.tsv`, `card_prevalence.txt`, `version.json`) and asserts a non-zero exit with an error message naming the missing file
- [ ] `pytest etl/ -q` passes from a clean checkout with no network and no `etl/raw_data/` present

### ETL-006: Generate, verify, and commit the real amr_seed.json
**Description:** As a developer, I want the pipeline run against real CARD data and the resulting lossless `amr_seed.json` checked against the source and committed, so Epic 2 can hydrate real data.

**Depends on:** ETL-005

**Acceptance Criteria:**
- [ ] `python etl/fetch_card.py` succeeds (requires network). If CARD is unreachable, leave the story incomplete and document the failure in `.ralph-tui/progress.md`; do not fabricate data
- [ ] Real column headers are re-confirmed against "Verified Data Facts"; any difference is fixed in the parsers and their fixtures/tests
- [ ] `python etl/build_amr_seed.py` writes `frontend/public/data/amr_seed.json` under 10 MB with no dangling references
- [ ] `etl/verify_seed_fidelity.py` (stdlib only) re-reads the raw TSVs and the emitted JSON. It exits non-zero on any mismatch, and its output is recorded in `etl/README.md`. It asserts:
  - emitted gene, pathogen, drug class, mechanism, HARBORS, CONFERS_RESISTANCE_TO, and USES_MECHANISM counts **equal** the counts computed directly from the input. Expected for v4.0.2: 6,440 genes, 413 pathogens, 48 drug classes, 8 mechanisms, 13,252 HARBORS, 13,363 CONFERS_RESISTANCE_TO, 6,503 USES_MECHANISM; other versions may differ, but input and output must match
  - every NCBI cell in every known-accession prevalence row appears unchanged in the matching HARBORS field
- [ ] KPC-2 spot-check passes:
  - gene `gene_aro3002312` exists with `cvtermId` `"38712"` and a `confersResistance` edge to `drug_carbapenem`
  - its HARBORS edge from `path_klebsiella_pneumoniae` has `perfectPct` 12.38, `perfectSource` `"NCBI WGS"`, `perfectPlasmidPct` 5.66, `strictVariantPct` 12.41, and `strictVariantPlasmidPct` 5.68
  - a HARBORS edge from `path_escherichia_coli` exists
  - `path_klebsiella_pneumoniae` has `isPriority: true`, and exactly 9 pathogens are priority
- [ ] Running the build a second time produces a byte-identical file
- [ ] `etl/README.md` documents:
  - the fetch and build commands and CLI flags
  - the data-fidelity principle and exactly which source columns are dropped and why
  - the meaning of the `perfect` and `strictVariant` fields, and of `null` values
  - the actual counts and file sizes produced
- [ ] `frontend/public/data/amr_seed.json` is not gitignored (it is the committed artifact); `etl/raw_data/` remains ignored

### ETL-007: Optional local verification with relate-db
**Description:** As a developer, I want `etl/verify_with_relate.py` to load `amr_seed.json` into a local `relate-db` database so Cypher ingestion and node/edge counts are validated before frontend work begins.

**Depends on:** ETL-006

**Acceptance Criteria:**
- [ ] Script imports the `relate-db` Python package (PyPI `relate-db`; inspect the installed package API before writing code — do not guess) and creates `./test_amr.rl` (gitignored)
- [ ] If `relate-db` is not importable, prints `pip install relate-db` instructions and exits 0; `etl/requirements-dev.txt` does not require it
- [ ] Ingestion uses parameterized `UNWIND $batch AS row` statements with an explicit assignment for every schema property; never `SET n += row` or `SET n = row`
  - Nodes: `MERGE (n:Label {id: row.id}) SET ...` for `:Pathogen`, `:ResistanceGene`, `:DrugClass`, `:Mechanism`
  - Edges: `MATCH` both endpoints, then `MERGE` for `HARBORS` (all 12 prevalence properties), `CONFERS_RESISTANCE_TO`, and `USES_MECHANISM`
  - Gene `models` is stored as three parallel string-list properties: `modelIds`, `modelNames`, and `modelTypes` (with `""` for a null type). Cypher properties cannot hold lists of maps
- [ ] `null` prevalence fields are simply not stored as properties (standard Cypher semantics); the README notes this
- [ ] Running the script twice yields identical counts (idempotent). Printed node counts per label and relationship counts per type must equal the JSON collection lengths; the script exits non-zero on mismatch
- [ ] These Cypher statements are documented in `etl/README.md` as the reference property mapping for Epic 2's `seedLoader.ts`

## Functional Requirements
- FR-1: `build_amr_seed.py`, `fetch_card.py`, and `verify_seed_fidelity.py` use only the Python standard library; `pytest` is the only dev dependency
- FR-2: All entity IDs are deterministic functions of source data (no random UUIDs, no row-order dependence, no wall-clock timestamps in output)
- FR-3: Semicolon-delimited multi-value fields are split into distinct nodes with deduplicated edges
- FR-4: Output JSON matches the "Output Schema" section exactly
- FR-5: **Lossless:** no source entity, pair, or prevalence value is filtered, pruned, or rounded. Text values are verbatim apart from whitespace trimming. The only omissions are the documented sequence columns and the redundant prevalence columns. Prevalence pairs with unknown accessions are listed in `metadata.skippedPrevalenceAccessions`
- FR-6: The ETL never filters by priority or prevalence; that is the frontend's job (Cypher `WHERE` clauses in Epic 2)
- FR-7: The build step runs end-to-end in under 60 seconds on real CARD data (the download is excluded)

## Non-Goals
- Frontend code (React, Relate WASM, NVL, Needle) — Epic 2
- Query-time filtering (priority pathogens, prevalence thresholds, perfect vs. strict) — Epic 2
- Redistributing raw CARD data: raw archives and TSVs stay gitignored; only the derived JSON is committed
- Sequence data (`Model Sequence ID`, `Protein Accession`, `DNA Accession`, FASTA files)
- CARD data sources beyond `aro_index.tsv` and `card_prevalence.txt`
- Incremental updates or diffing between CARD versions (full rebuild each time)
- Python type checking (mypy)

## Technical Considerations
- Prevalence archive size (~1.8 GB): open it with `tarfile.open(fileobj=response, mode="r|bz2")` (streaming mode) and stop after extracting `card_prevalence.txt.gz`; do not buffer the archive to disk
- Floats: parse with `float()` and serialize with Python's shortest round-trip `repr` (the `json` default) so values such as `12.38` are emitted exactly as in the source
- The ~6.5 MB raw seed compresses to ~400 KB with gzip, and GitHub Pages serves it gzip-compressed
- CARD data license: free for academic/non-commercial use; commercial use requires permission from McMaster University. Note this in `etl/README.md`

## Success Metrics
- `pytest etl/ -q` passes from a clean checkout with zero network access
- Real CARD v4.0.x data produces a valid, deterministic, lossless `amr_seed.json` under 10 MB with no dangling references
- `verify_seed_fidelity.py` passes: output counts equal input counts and every prevalence value round-trips
- KPC-2 spot-check passes (see ETL-006)

## Open Questions
- None blocking. Column names and counts are confirmed for v4.0.2; ETL-006 re-confirms them against whichever version is downloaded.
