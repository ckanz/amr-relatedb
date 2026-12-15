# CARD ETL

Offline Python pipeline (standard library only) that converts CARD's Broad Street ontology index and prevalence tables into the local JSON seed (`frontend/public/data/amr_seed.json`) and optional persistent Relate database (`etl/output/amr.rl`).

Zero raw or derived CARD data is committed to Git—all outputs under `etl/raw_data/`, `etl/output/`, `*.rl`, and `frontend/public/data/amr_seed.json` are gitignored.

## Quickstart

Run from the repository root:

```sh
# 1. Stream Broad Street once for aro_index.tsv, card.json, and optional aro.json;
#    then extract card_prevalence.txt into etl/raw_data/
python3 etl/fetch_card.py

# 2. Build deterministic JSON seed at frontend/public/data/amr_seed.json
python3 etl/build_amr_seed.py

# 3. (Optional, requires `pip install relate-db==1.2.0`) Build amr.rl for the MCP server
python3 etl/build_relate_db.py --force
```

Pass `--help` to any script for custom paths. `fetch_card.py` skips files that already exist; pass `--force` to re-download them.

## Data Mapping Notes

* **Nodes:** `Pathogen`, `ResistanceGene`, `DrugClass`, `Mechanism`.
* **Relationships:** `(:Pathogen)-[:HARBORS]->(:ResistanceGene)`, `(:ResistanceGene)-[:CONFERS_RESISTANCE_TO]->(:DrugClass)`, and `(:ResistanceGene)-[:USES_MECHANISM]->(:Mechanism)`.
* **Lossless prevalence:** Each `HARBORS` edge preserves all four NCBI percentage columns (Chromosome, Plasmid, WGS, Genomic Island) plus the maximum value and source for both `perfect` and `perfect_strict` criteria. Missing values stay `null` (never coerced to `0`).
* **Ontology annotations:** Optional `card.json` and `aro.json` files enrich genes with CARD descriptions and drug classes/mechanisms with normalized ARO accessions and descriptions. Missing files or terms leave these text properties `null`.
* **Pathogen resistome totals:** `drugClassCount` counts distinct drug classes reachable through harbored genes; `plasmidGeneCount` counts distinct harbored genes with a positive perfect or strict-variant plasmid percentage. `geneCount` remains the total number of harbored genes.
* **Omitted sequence fields:** Sequence-only columns (`Model Sequence ID`, `Protein Accession`, `DNA Accession`) are excluded to keep the browser seed under 10 MiB. See `etl/build_relate_db.py` for the exact Cypher ingestion statements.

## Tests

```sh
python3 -m pip install -r etl/requirements-dev.txt
python3 -m pytest etl/ -q
```

All tests run offline against synthetic fixtures in `etl/tests/fixtures/`.

## CARD Data Terms

CARD Ontologies are provided by McMaster University under CC-BY 4.0; CARD Resistomes & Variants prevalence data is free for academic and non-commercial use and requires permission from McMaster University for commercial use. See the root [README](../README.md) for full attribution.
