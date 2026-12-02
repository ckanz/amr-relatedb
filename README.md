# AMR Graph Explorer

# AMR Graph Explorer
An interactive, zero-backend browser application for exploring antimicrobial resistance knowledge from the Comprehensive Antibiotic Resistance Database (CARD). A Python ETL builds a deterministic JSON seed; Vite packages a React and TypeScript frontend that hydrates an in-browser Relate WASM Cypher engine.

## Architecture

```text
CARD archives
    │
    ▼
etl/fetch_card.py
    │
    ▼
etl/raw_data/  (untracked TSV inputs and version metadata)
    │
    ▼
etl/build_amr_seed.py
    │
    ▼
frontend/public/data/amr_seed.json
    │
    ▼
Vite build  →  frontend/dist/
    │
    ▼
GitHub Actions CI
    │
    ▼
GitHub Pages
```

The deployed app needs no backend, authentication, or persistent server. Raw CARD archives and TSVs remain local and are never committed or deployed.

## Prerequisites

- Python 3.11 or newer (`python3` may be named `python` on some systems)
- Node.js 22 or newer, including npm

Install the development dependencies from the repository root:

```sh
python3 -m pip install -r etl/requirements-dev.txt
cd frontend
npm ci
cd ..
```

The ETL itself uses only the Python standard library; the requirements file supplies pytest for its tests.

## Getting the data
Zero raw or derived CARD data is stored in Git. All historical and current artifacts (`amr_seed.json`, `etl/raw_data/`, `etl/output/`, `*.rl`, `*.pyc`) are ignored and must never be committed.

New contributors have two options:

1. Build the real seed from CARD (Requires network access):
```sh
python3 etl/fetch_card.py
python3 etl/build_amr_seed.py
```

2. Use the small synthetic development and test fixture (Clean-clone default, zero network access):
```sh
cd frontend
npm run seed:ensure
```

`npm run seed:ensure` automatically checks if an existing seed is a synthetic fixture copy. If the seed is absent, it copies `frontend/src/db/__tests__/fixtures/seed.fixture.json` into the expected public-data location and prints a prominent warning. CI runs this command before every frontend gate, so the job log identifies which data was tested and deployed.

The synthetic fixture supports development and automated gates, but it is not a substitute for the full CARD dataset when evaluating real-world results or performance. The full CARD data acquisition is manual or requires the ETL scripts.

## CARD data acquisition
Run the automated fetcher from the repository root:

```sh
python3 etl/fetch_card.py
```

It discovers the Broad Street and prevalence versions independently on the [CARD download page](https://card.mcmaster.ca/download), falling back to version 4.0.2 when discovery fails. Existing outputs are reused unless `--force` is supplied. Use `--version` and `--prevalence-version` to select versions explicitly.

Only two extracted inputs are needed:

- `aro_index.tsv` from the Broad Street archive
- `card_prevalence.txt`, decompressed from `card_prevalence.txt.gz` in the prevalence archive

The prevalence archive is approximately **1.8 GB**, but the fetcher streams it and stops after extracting the small gzip member near the start of the archive. It does not download the remaining archive contents.

### Manual download fallback

If automated retrieval fails, the script prints these instructions using the selected versions. For CARD 4.0.2, download and extract:

1. [Broad Street archive](https://card.mcmaster.ca/download/0/broadstreet-v4.0.2.tar.bz2): extract `aro_index.tsv` to `etl/raw_data/aro_index.tsv`.
2. [Prevalence archive](https://card.mcmaster.ca/download/6/prevalence-v4.0.2.tar.bz2): extract `card_prevalence.txt.gz`, decompress it, and place the result at `etl/raw_data/card_prevalence.txt`. The `/6/` path segment is intentional.

These downloads require network access and are manual when the fetcher cannot complete them. After placing the files, record their versions or update existing version metadata by running:

```sh
python3 etl/fetch_card.py --version 4.0.2 --prevalence-version 4.0.2
```

See [the ETL README](etl/README.md#data-fidelity) and [Verification](etl/README.md#verify) for the exact rules.

## Frontend development

From `frontend/`:

```sh
npm ci
npm run seed:ensure
npm run dev
```

Vite prints the local development URL. The frontend loads the selected seed, Relate engine, and visualization entirely in the browser.

## Using as an MCP Server & Interactive AI Widget
The MCP server exposes read-only AMR graph tools and a self-contained interactive widget to compatible AI hosts. It requires Python 3.11 or newer, Node.js 22 or newer, and a local AMR seed as described in [Getting the data](#getting-the-data). Install the MCP and frontend dependencies from the repository root:

```sh
python3 -m pip install -r mcp/requirements.txt
cd frontend && npm ci
```

If no seed is available, run `cd frontend && npm run seed:ensure` to install the synthetic development fixture before building the database. Then run the two setup commands from the repository root:

```sh
python3 etl/build_relate_db.py
cd frontend && npm run build:mcp
```

The first command creates `etl/output/amr.rl`; the second creates `frontend/dist-mcp/mcp-widget.html`. Run `python3 etl/build_relate_db.py --help` for input, output, batch-size, and overwrite options. The builder refuses to overwrite an existing database unless `--force` is supplied. **`amr.rl` must be rebuilt after seed changes**, for example with `python3 etl/build_relate_db.py --force`.

Both `etl/output/amr.rl` and `frontend/dist-mcp/` stay untracked; do not commit either generated asset. The widget build needs no CARD downloads and does not embed the seed.

Run the server with `python3 mcp/server.py`, or configure a host using one of the examples below. Replace every `<repo>` with the repository's absolute path. The server uses **stdio only**—there is no HTTP/SSE listener, authentication, or remote transport—and opens the database **read-only**, with no write tool or mutation path. It makes no network calls or filesystem writes at runtime.

By default, the server resolves `etl/output/amr.rl` and `frontend/dist-mcp/mcp-widget.html` from the repository root. The `AMR_DB_PATH` and `AMR_WIDGET_PATH` environment entries shown below are optional: omit the entire environment object to use those defaults, or set either entry to an absolute path or a path relative to the repository root. Startup fails with an actionable message if either asset is missing.

### Claude Desktop: `claude_desktop_config.json`

Merge this server into the existing configuration rather than replacing unrelated servers:

```json
{
  "mcpServers": {
    "amr-graph-explorer": {
      "command": "python3",
      "args": ["<repo>/mcp/server.py"],
      "env": {
        "AMR_DB_PATH": "<repo>/etl/output/amr.rl",
        "AMR_WIDGET_PATH": "<repo>/frontend/dist-mcp/mcp-widget.html"
      }
    }
  }
}
```

### VS Code: `.vscode/mcp.json`

```json
{
  "servers": {
    "amr-graph-explorer": {
      "type": "stdio",
      "command": "python3",
      "args": ["<repo>/mcp/server.py"],
      "env": {
        "AMR_DB_PATH": "<repo>/etl/output/amr.rl",
        "AMR_WIDGET_PATH": "<repo>/frontend/dist-mcp/mcp-widget.html"
      }
    }
  }
}
```

### OpenCode: `opencode.json`

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "amr-graph-explorer": {
        "type": "local",
        "command": ["python3", "<repo>/mcp/server.py"],
        "environment": {
          "AMR_DB_PATH": "<repo>/etl/output/amr.rl",
          "AMR_WIDGET_PATH": "<repo>/frontend/dist-mcp/mcp-widget.html"
        }
      }
    }
  }
}
```

### Manual verification checklist (outside agent gates)

These host and iframe checks are **manual** and are not part of CI or automated agent gates:

- [ ] Connect MCPJam or Claude Desktop to the server and ask: **“Show plasmid-borne carbapenem resistance in Klebsiella pneumoniae.”** Confirm that the response includes cited Markdown and the interactive graph.
- [ ] Confirm that resistance genes in the result have ARO citations linking to `https://card.mcmaster.ca/aro/<digits>`.
- [ ] Switch the host between light and dark themes and confirm that the widget follows the host theme.
- [ ] Click a node and confirm that the inspector opens and the selection is sent to the model context.
- [ ] Double-click a node and confirm that the app-only `expand_node` tool adds its one-hop neighborhood to the graph.

## Quality gates

Run the ETL gates from the repository root:

```sh
python3 -m py_compile etl/*.py
pytest etl/ -q
```

Run the MCP gates from the repository root (the MCP requirements include the Relate builder test dependency):

```sh
python3 -m py_compile etl/*.py mcp/*.py
python3 -m pytest etl/ -q
python3 -m pytest mcp/ -q
```

Run the frontend gates from `frontend/`:

```sh
npm run typecheck
npm run lint
npm run test
npm run build
npm run build:mcp
npm run budgets
npm run smoke:preview
```

`npm run budgets` requires a production build. `npm run build:mcp` also runs `frontend/scripts/check-mcp-bundle.mjs`, which asserts that the widget is a single self-contained HTML file within its size limit and has no external worker, seed, or WASM references. `npm run smoke:preview` performs its own build, starts a local production preview, checks the application entry and seed JSON, and verifies that the Relate `.wasm` response has `Content-Type: application/wasm`. ETL, MCP, and frontend gates require neither CARD network access nor `etl/raw_data/`; MCP tests build synthetic databases and use a stub widget rather than `amr_seed.json` or `frontend/dist-mcp/`.

After deployment, use the browser-based [production smoke checklist](frontend/README.md#production-smoke-checklist) and record measurements in [Performance](#performance).

## Data model

The seed follows Epic 1's [Output Schema](tasks/prd-amr-graph-explorer-epic-1-offline-etl-pipeline-card-amr_seedjson.md#output-schema-contract-for-epic-2). Its data-fidelity principle is a **lossless copy of the CARD graph source, minus sequence-level fields**. It retains every unique gene accession, drug class, mechanism, pathogen, and known-accession pathogen–gene pair. Prevalence accessions absent from the ARO index are listed in `metadata.skippedPrevalenceAccessions`, not silently discarded.

Each pathogen–gene `HARBORS` edge retains the maximum and all four NCBI percentage cells for both CARD criteria. `perfect*` comes from `Criteria == "perfect"`; `strictVariant*` comes from `Criteria == "perfect_strict"`. Missing criteria or cells remain JSON `null` and are not converted to zero.

**Keep all data in Relate, filter in Cypher.** The ETL does not pre-filter the graph and the frontend does not pre-filter the seed before hydration. Parameterized Cypher queries apply three shared `QueryFilters` controls:

| Control | Default | Exact semantics |
| --- | --- | --- |
| **Priority pathogens only** (`priorityOnly`) | On | Restricts pathogen results to `isPriority = true`; turn it off to include non-priority pathogens. |
| **Min prevalence** (`minPrevalence`) | `0.25%` | Requires the active prevalence percentage to be greater than or equal to the selected value. Options are 0%, 0.25%, 1%, and 5%. |
| **Include strict variants** (`includeStrictVariants`) | Off | Off thresholds on `perfectPct`; on thresholds on `strictVariantPct`. The corresponding plasmid field determines plasmid-borne styling. |

A missing active-mode value fails the Cypher comparison and excludes that edge, **even at a 0% threshold**. Missing values are never treated as zero. Strict-variant results therefore include strict-only relationships that perfect-only mode excludes; source data guarantees that strict values are at least their corresponding perfect values when both exist.

## Updating CARD data

ETL re-runs are manual and are never triggered automatically. From the repository root:

1. Fetch the desired new versions, using `--force` when replacing existing outputs:

```sh
python3 etl/fetch_card.py --force
```

2. Rebuild and independently verify the seed:

```sh
python3 etl/build_amr_seed.py
python3 etl/verify_seed_fidelity.py --check-kpc2
```

3. Review all printed collection counts, skipped accessions, version metadata, and the KPC-2 spot-check.
4. Run every command in [Quality gates](#quality-gates).

During the **public phase**, the seed is gitignored and must never be committed. Each contributor builds it locally, while `npm run seed:ensure` supplies the synthetic fixture when it is absent. A public deployment uses that fixture by default; serving real CARD-derived data publicly is a separate maintainer decision.

## Architecture

```text
CARD archives
    │
    ▼
etl/fetch_card.py
    │
    ▼
etl/raw_data/  (untracked TSV inputs and version metadata)
    │
    ▼
etl/build_amr_seed.py
    │
    ▼
frontend/public/data/amr_seed.json
    │
    ▼
Vite build  →  frontend/dist/
    │
    ▼
GitHub Actions CI
    │
    ▼
GitHub Pages
```

The deployed app needs no backend, authentication, or persistent server. Raw CARD archives and TSVs remain local and are never committed or deployed.

## Prerequisites

- Python 3.11 or newer (`python3` may be named `python` on some systems)
- Node.js 22 or newer, including npm

Install the development dependencies from the repository root:

```sh
python3 -m pip install -r etl/requirements-dev.txt
cd frontend
npm ci
cd ..
```

The ETL itself uses only the Python standard library; the requirements file supplies pytest for its tests.

## Getting the data

While this repository is private, the real CARD-derived `frontend/public/data/amr_seed.json` is committed and ready to use. Do not remove, rewrite, or stop tracking it during this phase.

New contributors without the seed have two options:

1. Build the real seed from CARD, from the repository root:

   ```sh
   python3 etl/fetch_card.py
   python3 etl/build_amr_seed.py
   ```

2. Use the small synthetic development and test fixture instead:

   ```sh
   cd frontend
   npm run seed:ensure
   ```

`npm run seed:ensure` never changes an existing seed. If the seed is absent, it copies `frontend/src/db/__tests__/fixtures/seed.fixture.json` into the expected public-data location and prints a prominent warning. CI runs this command before every frontend gate, so the job log identifies which data was tested and deployed.

The synthetic fixture supports development and automated gates, but it is not a substitute for the full CARD dataset when evaluating real-world results or performance. The maintainer must follow [Going public without CARD-derived data](docs/going-public.md) before changing repository visibility.

## CARD data acquisition

Run the automated fetcher from the repository root:

```sh
python3 etl/fetch_card.py
```

It discovers the Broad Street and prevalence versions independently on the [CARD download page](https://card.mcmaster.ca/download), falling back to version 4.0.2 when discovery fails. Existing outputs are reused unless `--force` is supplied. Use `--version` and `--prevalence-version` to select versions explicitly.

Only two extracted inputs are needed:

- `aro_index.tsv` from the Broad Street archive
- `card_prevalence.txt`, decompressed from `card_prevalence.txt.gz` in the prevalence archive

The prevalence archive is approximately **1.8 GB**, but the fetcher streams it and stops after extracting the small gzip member near the start of the archive. It does not download the remaining archive contents.

### Manual download fallback

If automated retrieval fails, the script prints these instructions using the selected versions. For CARD 4.0.2, download and extract:

1. [Broad Street archive](https://card.mcmaster.ca/download/0/broadstreet-v4.0.2.tar.bz2): extract `aro_index.tsv` to `etl/raw_data/aro_index.tsv`.
2. [Prevalence archive](https://card.mcmaster.ca/download/6/prevalence-v4.0.2.tar.bz2): extract `card_prevalence.txt.gz`, decompress it, and place the result at `etl/raw_data/card_prevalence.txt`. The `/6/` path segment is intentional.

These downloads require network access and are manual when the fetcher cannot complete them. After placing the files, record their versions or update existing version metadata by running:

```sh
python3 etl/fetch_card.py --version 4.0.2 --prevalence-version 4.0.2
```

See [the ETL README](etl/README.md) for all fetch options and metadata behavior.

## Run the ETL

From the repository root:

```sh
python3 etl/fetch_card.py
python3 etl/build_amr_seed.py
python3 etl/verify_seed_fidelity.py --check-kpc2
```

The builder validates entity references, preserves source values except for documented whitespace and multi-value normalization, sorts collections deterministically, and rejects output over 10 MiB. Identical inputs and version metadata produce byte-identical output.

The fidelity verifier independently rereads both TSV inputs, compares every collection and prevalence cell with the seed, and checks the known KPC-2 values and priority pathogens. Review its printed counts and KPC-2 result; any mismatch exits non-zero. See [Data fidelity](etl/README.md#data-fidelity) and [Verification](etl/README.md#verify) for the exact rules.

## Frontend development

From `frontend/`:

```sh
npm ci
npm run seed:ensure
npm run dev
```

Vite prints the local development URL. The frontend loads the selected seed, Relate engine, and visualization entirely in the browser.

## Using as an MCP Server & Interactive AI Widget

The MCP server exposes read-only AMR graph tools and a self-contained interactive widget to compatible AI hosts. It requires Python 3.11 or newer, Node.js 22 or newer, and a local AMR seed as described in [Getting the data](#getting-the-data). Install the MCP and frontend dependencies from the repository root:

```sh
python3 -m pip install -r mcp/requirements.txt
cd frontend && npm ci
```

If no seed is available, run `cd frontend && npm run seed:ensure` to install the synthetic development fixture before building the database. Then run the two setup commands from the repository root:

```sh
python3 etl/build_relate_db.py
cd frontend && npm run build:mcp
```

The first command creates `etl/output/amr.rl`; the second creates `frontend/dist-mcp/mcp-widget.html`. Run `python3 etl/build_relate_db.py --help` for input, output, batch-size, and overwrite options. The builder refuses to overwrite an existing database unless `--force` is supplied. **`amr.rl` must be rebuilt after seed changes**, for example with `python3 etl/build_relate_db.py --force`.

Both `etl/output/amr.rl` and `frontend/dist-mcp/` stay untracked; do not commit either generated asset. The widget build needs no CARD downloads and does not embed the seed.

Run the server with `python3 mcp/server.py`, or configure a host using one of the examples below. Replace every `<repo>` with the repository's absolute path. The server uses **stdio only**—there is no HTTP/SSE listener, authentication, or remote transport—and opens the database **read-only**, with no write tool or mutation path. It makes no network calls or filesystem writes at runtime.

By default, the server resolves `etl/output/amr.rl` and `frontend/dist-mcp/mcp-widget.html` from the repository root. The `AMR_DB_PATH` and `AMR_WIDGET_PATH` environment entries shown below are optional: omit the entire environment object to use those defaults, or set either entry to an absolute path or a path relative to the repository root. Startup fails with an actionable message if either asset is missing.

### Claude Desktop: `claude_desktop_config.json`

Merge this server into the existing configuration rather than replacing unrelated servers:

```json
{
  "mcpServers": {
    "amr-graph-explorer": {
      "command": "python3",
      "args": ["<repo>/mcp/server.py"],
      "env": {
        "AMR_DB_PATH": "<repo>/etl/output/amr.rl",
        "AMR_WIDGET_PATH": "<repo>/frontend/dist-mcp/mcp-widget.html"
      }
    }
  }
}
```

### VS Code: `.vscode/mcp.json`

```json
{
  "servers": {
    "amr-graph-explorer": {
      "type": "stdio",
      "command": "python3",
      "args": ["<repo>/mcp/server.py"],
      "env": {
        "AMR_DB_PATH": "<repo>/etl/output/amr.rl",
        "AMR_WIDGET_PATH": "<repo>/frontend/dist-mcp/mcp-widget.html"
      }
    }
  }
}
```

### OpenCode: `opencode.json`

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "amr-graph-explorer": {
        "type": "local",
        "command": ["python3", "<repo>/mcp/server.py"],
        "environment": {
          "AMR_DB_PATH": "<repo>/etl/output/amr.rl",
          "AMR_WIDGET_PATH": "<repo>/frontend/dist-mcp/mcp-widget.html"
        }
      }
    }
  }
}
```

### Manual verification checklist (outside agent gates)

These host and iframe checks are **manual** and are not part of CI or automated agent gates:

- [ ] Connect MCPJam or Claude Desktop to the server and ask: **“Show plasmid-borne carbapenem resistance in Klebsiella pneumoniae.”** Confirm that the response includes cited Markdown and the interactive graph.
- [ ] Confirm that resistance genes in the result have ARO citations linking to `https://card.mcmaster.ca/aro/<digits>`.
- [ ] Switch the host between light and dark themes and confirm that the widget follows the host theme.
- [ ] Click a node and confirm that the inspector opens and the selection is sent to the model context.
- [ ] Double-click a node and confirm that the app-only `expand_node` tool adds its one-hop neighborhood to the graph.

## Quality gates

Run the ETL gates from the repository root:

```sh
python3 -m py_compile etl/*.py
pytest etl/ -q
```

Run the MCP gates from the repository root (the MCP requirements include the Relate builder test dependency):

```sh
python3 -m py_compile etl/*.py mcp/*.py
python3 -m pytest etl/ -q
python3 -m pytest mcp/ -q
```

Run the frontend gates from `frontend/`:

```sh
npm run typecheck
npm run lint
npm run test
npm run build
npm run build:mcp
npm run budgets
npm run smoke:preview
```

`npm run budgets` requires a production build. `npm run build:mcp` also runs `frontend/scripts/check-mcp-bundle.mjs`, which asserts that the widget is a single self-contained HTML file within its size limit and has no external worker, seed, or WASM references. `npm run smoke:preview` performs its own build, starts a local production preview, checks the application entry and seed JSON, and verifies that the Relate `.wasm` response has `Content-Type: application/wasm`. ETL, MCP, and frontend gates require neither CARD network access nor `etl/raw_data/`; MCP tests build synthetic databases and use a stub widget rather than `amr_seed.json` or `frontend/dist-mcp/`.

After deployment, use the browser-based [production smoke checklist](frontend/README.md#production-smoke-checklist) and record measurements in [Performance](#performance).

## Data model

The seed follows Epic 1's [Output Schema](tasks/prd-amr-graph-explorer-epic-1-offline-etl-pipeline-card-amr_seedjson.md#output-schema-contract-for-epic-2). Its data-fidelity principle is a **lossless copy of the CARD graph source, minus sequence-level fields**. It retains every unique gene accession, drug class, mechanism, pathogen, and known-accession pathogen–gene pair. Prevalence accessions absent from the ARO index are listed in `metadata.skippedPrevalenceAccessions`, not silently discarded.

Each pathogen–gene `HARBORS` edge retains the maximum and all four NCBI percentage cells for both CARD criteria. `perfect*` comes from `Criteria == "perfect"`; `strictVariant*` comes from `Criteria == "perfect_strict"`. Missing criteria or cells remain JSON `null` and are not converted to zero.

**Keep all data in Relate, filter in Cypher.** The ETL does not pre-filter the graph and the frontend does not pre-filter the seed before hydration. Parameterized Cypher queries apply three shared `QueryFilters` controls:

| Control | Default | Exact semantics |
| --- | --- | --- |
| **Priority pathogens only** (`priorityOnly`) | On | Restricts pathogen results to `isPriority = true`; turn it off to include non-priority pathogens. |
| **Min prevalence** (`minPrevalence`) | `0.25%` | Requires the active prevalence percentage to be greater than or equal to the selected value. Options are 0%, 0.25%, 1%, and 5%. |
| **Include strict variants** (`includeStrictVariants`) | Off | Off thresholds on `perfectPct`; on thresholds on `strictVariantPct`. The corresponding plasmid field determines plasmid-borne styling. |

A missing active-mode value fails the Cypher comparison and excludes that edge, **even at a 0% threshold**. Missing values are never treated as zero. Strict-variant results therefore include strict-only relationships that perfect-only mode excludes; source data guarantees that strict values are at least their corresponding perfect values when both exist.

## Updating CARD data

ETL re-runs are manual and are never triggered automatically. From the repository root:

1. Fetch the desired new versions, using `--force` when replacing existing outputs:

   ```sh
   python3 etl/fetch_card.py --force
   ```

2. Rebuild and independently verify the seed:

   ```sh
   python3 etl/build_amr_seed.py
   python3 etl/verify_seed_fidelity.py --check-kpc2
   ```

3. Review all printed collection counts, skipped accessions, version metadata, and the KPC-2 spot-check.
4. Run every command in [Quality gates](#quality-gates).

During the **private phase**, commit the reviewed `amr_seed.json` update. During the **public phase**, after completing [the go-public runbook](docs/going-public.md), the seed is gitignored and must never be committed. Each contributor builds it locally, while `npm run seed:ensure` supplies the synthetic fixture when it is absent. A public deployment uses that fixture by default; serving real CARD-derived data publicly is a separate maintainer decision.

## CI

`.github/workflows/ci.yml` runs on pushes to `main`, every pull request, and manual workflow dispatches.

- The `etl` job installs Python dependencies, checks Python syntax, and runs pytest.
- The `mcp` job installs `mcp/requirements.txt`, compiles the ETL and MCP Python sources, and runs the Relate-dependent builder test together with the MCP tests. It needs no database, seed, widget build, or artifact from another job.
- The `frontend` job runs `npm ci`, selects or reports the seed with `npm run seed:ensure`, then runs all frontend quality gates including the standalone build, MCP widget build and artifact assertions, budgets, and the production-preview smoke check.
- A failure in any job fails the workflow and prevents deployment.
- Pull requests receive a seven-day `frontend-dist` build artifact for manual preview; they do not deploy to Pages.

No CI job needs CARD network access or the untracked raw inputs. CI uses the real seed when present and otherwise uses the synthetic fixture without requiring workflow changes.

## Deployment

The site is deployed to **GitHub Pages** by `.github/workflows/ci.yml`. As a one-time repository setting, a maintainer must select **Settings → Pages → Source: GitHub Actions**. Creating the remote, changing repository settings, and observing the live site are manual maintainer steps.

On every push to `main`, the ETL and frontend jobs run all quality gates. After they pass, the frontend job uploads `frontend/dist` with `actions/upload-pages-artifact`, and the `deploy` job publishes it with `actions/deploy-pages`. The deploy job then runs `node frontend/scripts/smoke-static.mjs` against the live URL, retrying up to five times ten seconds apart to verify `index.html`, the Relate WASM asset with `Content-Type: application/wasm`, and the seed JSON. Deployment never commits build output.

Live site: `https://<owner>.github.io/<repo>/`

Replace the placeholder after the first successful deployment. A public deployment serves whichever seed CI selected; after the public-history scrub, that is the synthetic fixture unless the maintainer explicitly chooses another data policy.

For a pull request preview, download and extract the `frontend-dist` artifact from the CI workflow run. From `frontend/`, serve the extracted directory with Vite:

```sh
npx vite preview --outDir <dir>
```

That preview requires a downloaded artifact and is therefore a manual verification step. Any static HTTP server can serve the same directory instead.

## Size budgets

`npm run budgets` checks the production build in `frontend/dist/` and prints the raw and gzipped size of the seed JSON, all JavaScript assets combined, and all WASM assets combined. Run it after `npm run build`; CI runs the same check after every frontend build.

| Measurement | Warning | Failure budget |
| --- | --- | --- |
| Raw seed JSON | Over 9 MiB | Over 10 MiB |
| Gzipped seed JSON | — | Over 1 MiB |
| Raw WASM assets | — | Over 9 MiB |
| Gzipped JavaScript assets | — | Over 600 KiB |

The gzip measurements reflect the compressed payload downloaded from hosts such as GitHub Pages. Warnings report approaching seed growth without failing CI; exceeding any failure budget exits non-zero and fails the workflow. All budgets use binary units (1 KiB = 1,024 bytes; 1 MiB = 1,048,576 bytes).

To tune the budgets, edit the documented constants at the top of `frontend/scripts/check-budgets.mjs`. When adjusting the JavaScript budget, gzip each `dist/assets/*.js` asset separately and sum the results, add approximately 25% headroom, and round up to the nearest 100 KiB. Record the new measurement beside the constant.

## Performance

The app records User Timing marks and measures for seed fetching, hydration, and time-to-interactive. After hydration completes, the browser console prints one summary line:

```text
[amr] seed fetch 85 ms, hydration 640 ms, interactive 910 ms
```

Results from the live deployment (the maintainer records these after the first deploy using the [production smoke checklist](frontend/README.md#production-smoke-checklist)):

| Measurement | Result | Target |
| --- | --- | --- |
| Full-dataset load (cold) | TBD | Recorded for trend tracking |
| Full-dataset hydration | TBD | Under 4 s |
| Time-to-interactive | TBD | Under 5 s |

The targets apply on a standard laptop. Node measured approximately 2.6 s for full-dataset hydration during development, and browsers are typically somewhat slower. Queries should remain under 300 ms in every filter combination. Browser measurements and console inspection are manual; the synthetic fixture's timings do not represent full-dataset performance.

## Working with ralph-tui

The three source PRDs are the `tasks/prd-*.md` documents, with machine-readable conversions in `tasks/prd-epic-1.json`, `tasks/prd-epic-2.json`, and `tasks/prd-epic-3.json`. The epics were run in dependency order:

```sh
ralph-tui run --prd tasks/prd-epic-1.json
ralph-tui run --prd tasks/prd-epic-2.json
ralph-tui run --prd tasks/prd-epic-3.json
```

These are the orchestration commands used to build the project, not normal contributor setup commands; rerunning them starts another ralph-tui implementation session. `.ralph-tui/progress.md` carries implementation context, verification results, and reusable codebase patterns between epics.

## Licensing & attribution

- **CARD data:** [CARD's terms](https://card.mcmaster.ca/about) permit academic and non-commercial use; commercial use requires permission from McMaster University. Attribute McMaster University as the source. Primary citation: [Alcock et al. (2023), “CARD 2023: Expanded Curation, Support for Machine Learning, and Resistome Prediction at the Comprehensive Antibiotic Resistance Database,” *Nucleic Acids Research* 51, D690–D699](https://www.ncbi.nlm.nih.gov/pubmed/36263822).
- **Needle:** `@neo4j-ndl/*` packages are licensed under GPL-3.0.
- **NVL:** `@neo4j-nvl/*` packages use a custom Neo4j license; consult `LICENSE.txt` in the installed packages.
- **This project:** no project license has been selected yet. The maintainer must choose one compatible with the dependency licenses, particularly Needle's GPL-3.0, and the CARD data terms, then add `LICENSE` (Epic 3 Manual Step 5).

Raw CARD archives and TSVs are never committed or deployed. The derived `frontend/public/data/amr_seed.json` is committed only while the repository is private and must be purged from all history before publication using [docs/going-public.md](docs/going-public.md). The deployed site is another copy of the data: whether a public deployment serves the real seed is the maintainer's explicit decision, with the synthetic fixture as the post-scrub default.
