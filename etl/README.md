# CARD ETL

The offline ETL converts CARD's ARO index and prevalence table into the lossless graph seed at `frontend/public/data/amr_seed.json`. The generated JSON is committed; downloaded archives and extracted source files under `etl/raw_data/` are not.

## Fetch

```sh
python3 etl/fetch_card.py
```

The script discovers the latest version from the CARD download page and falls back to the pinned `4.0.2` release if discovery fails. It writes `aro_index.tsv`, `card_prevalence.txt`, and `version.json` to `etl/raw_data/`.

Options:

- `--version VERSION`: Broad Street archive version.
- `--prevalence-version VERSION`: prevalence archive version; defaults to the selected CARD version.
- `--raw-dir PATH`: raw-data destination.
- `--force`: replace downloaded files instead of reusing existing outputs.

The prevalence archive is streamed and closed as soon as `card_prevalence.txt.gz` has been extracted and decompressed. On failure, the script prints the exact manual-download URLs and destinations.

## Build

```sh
python3 etl/build_amr_seed.py
```

Options:

- `--raw-dir PATH`: input directory; defaults to `etl/raw_data`.
- `--out PATH`: output JSON; defaults to `frontend/public/data/amr_seed.json`.

The build has no priority, prevalence, or orphan filtering. It validates all edge references, sorts every collection deterministically, obtains version metadata only from `version.json`, and rejects output larger than 10 MB. Identical inputs produce byte-identical output.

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

## Tests

```sh
python3 -m py_compile etl/*.py
python3 -m pytest etl/ -q
```

Tests use synthetic fixtures and require neither network access nor `etl/raw_data/`.

## CARD license

CARD data is free for academic and non-commercial use. Commercial use requires permission from McMaster University. Raw CARD data is not redistributed by this repository; only the derived JSON seed is committed.
