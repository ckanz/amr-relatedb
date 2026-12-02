# CARD ETL
The offline ETL converts CARD's ARO index and prevalence table into the lossless graph seed at `frontend/public/data/amr_seed.json`. The generated JSON is committed; downloaded archives and extracted source files under `etl/raw_data/` are not.

## Fetch
... [rest of the content remains the same, but the high-level description is updated to reflect zero-data policy] ...

*Note: For a permanent zero-data repository, `frontend/public/data/amr_seed.json` must be untracked. Contributors should use the synthetic fixture provided by `npm run seed:ensure` for development and CI.*

The offline ETL converts CARD's ARO index and prevalence table into the lossless graph seed at `frontend/public/data/amr_seed.json`. The generated JSON is committed; downloaded archives and extracted source files under `etl/raw_data/` are not.

## Fetch

```sh
python3 etl/fetch_card.py
```

The script discovers the latest Broad Street and prevalence versions independently from the CARD download page (CARD versions the two archives separately) and falls back to the pinned `4.0.2` release for any version it cannot discover. It writes `aro_index.tsv`, `card_prevalence.txt`, and `version.json` to `etl/raw_data/`.

Options:

- `--version VERSION`: Broad Street archive version; defaults to the latest discovered version.
- `--prevalence-version VERSION`: prevalence archive version; defaults to the latest discovered prevalence version.
- `--raw-dir PATH`: raw-data destination.
- `--force`: replace downloaded files instead of reusing existing outputs.

`version.json` describes the files actually on disk. A file's version and `retrievedAt` are recorded only when that file is downloaded; reusing existing files leaves `version.json` untouched and prints a `--force` hint if a newer version is available. Rebuilding the seed therefore stays byte-identical until the raw data really changes. If files were placed manually and no `version.json` exists, the requested versions are recorded with a warning.

Every request uses a 60-second socket timeout. The prevalence archive is streamed and closed as soon as `card_prevalence.txt.gz` has been extracted and decompressed. On failure, the script prints the exact manual-download URLs, destinations, and how to record the versions afterwards.

## Build

```sh
python3 etl/build_amr_seed.py
```

Options:

- `--raw-dir PATH`: input directory; defaults to `etl/raw_data`.
- `--out PATH`: output JSON; defaults to `frontend/public/data/amr_seed.json`.

The build has no priority, prevalence, or orphan filtering. It validates all edge references, sorts every collection deterministically, obtains version metadata only from `version.json`, and rejects output larger than 10 MiB (10,485,760 bytes, `MAX_OUTPUT_BYTES`). Identical inputs produce byte-identical output.

## Data fidelity

Every unique ARO accession, drug class, resistance mechanism, pathogen, and known-accession `(pathogen, gene)` prevalence pair is represented. Display text is preserved verbatim except for surrounding whitespace. Lowercasing and slugging are used only for IDs and matching. Multi-value fields are split on semicolons, with empty tokens removed and duplicate relationships deduplicated.

Only these source columns are omitted:

- From `aro_index.tsv`: `Model Sequence ID`, `Protein Accession`, and `DNA Accession`, because they are sequence-level fields outside the graph's scope.
- From `card_prevalence.txt`: `Name` and `ARO Categories`, because they duplicate ARO index data. `Model ID` and `Model Type` are retained through each gene's `models` entries rather than repeated on HARBORS edges.

Prevalence accessions absent from the ARO index cannot be attached to genes. They are listed in `metadata.skippedPrevalenceAccessions` rather than silently discarded.

Each HARBORS edge retains all four NCBI percentage cells for both criteria. `perfect*` fields come from the `perfect` row; `strictVariant*` fields come from the `perfect_strict` row. `perfectPct` and `strictVariantPct` are the maxima of their four cells, and `perfectSource` and `strictVariantSource` name the source column. Maximum ties use Chromosome, Plasmid, WGS, Genomic Island order.

A missing criteria row gives that criteria's six fields JSON `null` values. An empty or non-numeric NCBI cell is also `null` and is excluded from the maximum; if all four cells are null, the corresponding maximum and source are null. Numeric values are serialized as Python floats without rounding.

## Verify

```sh
python3 etl/verify_seed_fidelity.py --check-kpc2
```

Options:

- `--raw-dir PATH`: raw CARD input directory.
- `--seed PATH`: generated seed to verify.
- `--check-kpc2`: additionally verify the real-data KPC-2 values, Escherichia coli edge, carbapenem relationship, CVTERM ID, and nine priority pathogens.

The verifier independently re-reads both TSVs. It checks collection counts and entity/relationship sets against the inputs, then checks every NCBI cell in each known-accession prevalence row against its HARBORS field. Any mismatch exits non-zero.

Verification output for the CARD files downloaded on 2026-11-18 (both archive versions `4.0.2`):

```text
genes: 6458 (matches input)
pathogens: 413 (matches input)
drugClasses: 53 (matches input)
mechanisms: 8 (matches input)
harbors: 13246 (matches input)
confersResistance: 13686 (matches input)
usesMechanism: 6521 (matches input)
NCBI prevalence cells verified: 80108
KPC-2 spot-check: passed
Priority pathogens: 9
Fidelity verification passed
```

These are the counts in the upstream files retrieved on that date; in particular, the current `4.0.2` inputs contain more catalog entries and drug classes than the earlier verified totals in the epic PRD. Verification always derives expected counts from the downloaded inputs.

The seed contains 9 priority pathogens, 6,465 strict-only HARBORS edges, and 3 skipped prevalence accessions (`ARO:3004292`, `ARO:3004818`, `ARO:3005040`). Its size is **8,032,745 bytes raw** and **418,949 bytes gzipped**. Two consecutive builds produced the same SHA-256 digest: `2093b5aa169ab7e12c59175a4e6065e1f8fef914b5ce33a83f8112b5afefca28`.

## Persistent Relate database

Install the native dependency and build the self-contained database used by local tooling:

```sh
pip install relate-db==1.2.0
python3 etl/build_relate_db.py
```

The builder reads `frontend/public/data/amr_seed.json` and writes `etl/output/amr.rl`. It uses the shared ETL-007 statements in `relate_schema.py`, creates missing output directories, and atomically replaces the destination only after the temporary database has been closed. The generated `etl/output/` directory is untracked (as are all `*.rl` files).

Options:

- `--input PATH`: input seed; defaults to `frontend/public/data/amr_seed.json`.
- `--output PATH`: database destination; defaults to `etl/output/amr.rl`.
- `--batch-size N`: rows per `UNWIND` statement; defaults to 5000.
- `--force`: rebuild from scratch and replace an existing database. Without this option, an existing destination is left untouched and the command exits non-zero.

Run `python3 etl/build_relate_db.py --help` for the CLI reference. A successful build prints every node-label and relationship-type count plus the final database path.

## Optional Relate verification

`relate-db` is optional and is not included in `requirements-dev.txt`. Install and run the local graph check with:

```sh
pip install relate-db
python3 etl/verify_with_relate.py
python3 etl/verify_with_relate.py
```

The PyPI package `relate-db` is imported as `relate`. If it is not installed, the verifier prints `pip install relate-db` and exits successfully without reading the seed. If it is installed but fails to import (for example, a missing native library), the verifier exits non-zero instead of skipping. Otherwise, it creates `test_amr.rl` in the current working directory; `*.rl` is gitignored.

Options:

- `--seed PATH`: seed to load; defaults to `frontend/public/data/amr_seed.json`.
- `--database PATH`: Relate database; defaults to `./test_amr.rl`.
- `--batch-size N`: rows per `UNWIND` statement; defaults to 5000.
- `--reset`: run `MATCH (n) DETACH DELETE n` before loading. Without it, existing data is kept, so a database left over from an older seed fails the count check; the error message suggests `--reset`.

Ingestion uses parameterized batches and `MERGE`, so repeated runs are idempotent. The following statements are the reference property mapping for Epic 2's `seedLoader.ts`:

```cypher
UNWIND $batch AS row
MERGE (n:Pathogen {id: row.id})
SET n.name = row.name,
    n.isPriority = row.isPriority,
    n.geneCount = row.geneCount
```

```cypher
UNWIND $batch AS row
MERGE (n:ResistanceGene {id: row.id})
SET n.aroAccession = row.aroAccession,
    n.name = row.name,
    n.geneFamily = row.geneFamily,
    n.cvtermId = row.cvtermId,
    n.shortName = row.shortName,
    n.modelIds = row.modelIds,
    n.modelNames = row.modelNames,
    n.modelTypes = row.modelTypes
```

Gene `models` become the three parallel string-list properties `modelIds`, `modelNames`, and `modelTypes`, preserving model order. A null `modelType` is represented by `""` because Cypher properties cannot hold lists of maps.

```cypher
UNWIND $batch AS row
MERGE (n:DrugClass {id: row.id})
SET n.name = row.name
```

```cypher
UNWIND $batch AS row
MERGE (n:Mechanism {id: row.id})
SET n.name = row.name
```

```cypher
UNWIND $batch AS row
MATCH (source:Pathogen {id: row.from}),
      (target:ResistanceGene {id: row.to})
MERGE (source)-[r:HARBORS]->(target)
SET r.perfectPct = row.perfectPct,
    r.perfectSource = row.perfectSource,
    r.perfectChromosomePct = row.perfectChromosomePct,
    r.perfectPlasmidPct = row.perfectPlasmidPct,
    r.perfectWgsPct = row.perfectWgsPct,
    r.perfectGenomicIslandPct = row.perfectGenomicIslandPct,
    r.strictVariantPct = row.strictVariantPct,
    r.strictVariantSource = row.strictVariantSource,
    r.strictVariantChromosomePct = row.strictVariantChromosomePct,
    r.strictVariantPlasmidPct = row.strictVariantPlasmidPct,
    r.strictVariantWgsPct = row.strictVariantWgsPct,
    r.strictVariantGenomicIslandPct = row.strictVariantGenomicIslandPct
```

```cypher
UNWIND $batch AS row
MATCH (source:ResistanceGene {id: row.from}),
      (target:DrugClass {id: row.to})
MERGE (source)-[:CONFERS_RESISTANCE_TO]->(target)
```

```cypher
UNWIND $batch AS row
MATCH (source:ResistanceGene {id: row.from}),
      (target:Mechanism {id: row.to})
MERGE (source)-[:USES_MECHANISM]->(target)
```

Explicit assignments are used for every property; rows are never applied wholesale with `SET n += row`, `SET n = row`, or their relationship equivalents. JSON null prevalence values bind as Cypher null and are not stored as properties. A missing criteria row therefore leaves all six corresponding HARBORS properties absent in Relate.

After ingestion, the script queries node counts for `Pathogen`, `ResistanceGene`, `DrugClass`, and `Mechanism`, plus relationship counts for `HARBORS`, `CONFERS_RESISTANCE_TO`, and `USES_MECHANISM`. Every printed count must equal the corresponding JSON collection length or the script exits non-zero. Two runs against the real seed both produce:

```text
Pathogen: 413 (matches seed)
ResistanceGene: 6458 (matches seed)
DrugClass: 53 (matches seed)
Mechanism: 8 (matches seed)
HARBORS: 13246 (matches seed)
CONFERS_RESISTANCE_TO: 13686 (matches seed)
USES_MECHANISM: 6521 (matches seed)
Database: test_amr.rl
Relate verification passed
```

## Tests

```sh
python3 -m py_compile etl/*.py
python3 -m pytest etl/ -q
```

Tests use synthetic fixtures and require neither network access nor `etl/raw_data/`.

## CARD license

CARD data is free for academic and non-commercial use. Commercial use requires permission from McMaster University. Raw CARD data is not redistributed by this repository; only the derived JSON seed is committed.
