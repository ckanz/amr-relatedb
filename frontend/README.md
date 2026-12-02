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

During the **public phase**, the seed is gitignored and must never be committed. Each contributor builds it locally, while `npm run seed:ensure` supplies the synthetic fixture when it is absent. A public deployment uses that fixture by default; serving real CARD-derived data publicly is a separate maintainer decision. Frontend

A Vite, React 19, and TypeScript application that runs the Relate Cypher engine and the CARD AMR graph entirely in the browser.

## Development

```sh
npm ci
npm run dev
```

## Quality gates

```sh
npm run typecheck
npm run lint
npm run test
npm run build
```

## Static production smoke check

`npm run smoke:preview` builds the app, starts `vite preview` on port 4173, and verifies that the production output serves the application entry, the Relate WASM asset, and the AMR seed:

```sh
npm run smoke:preview
```

The underlying checker accepts any deployed base URL, including a path prefix, so Epic 3 can reuse it against GitHub Pages:

```sh
node scripts/smoke-static.mjs https://owner.github.io/amr-graph-explorer/
```

It checks that `index.html` returns 200, finds the JavaScript entry and the hashed `.wasm` asset, verifies the WASM `Content-Type` is `application/wasm`, and confirms that every seed collection length matches `metadata.counts`.

## Production smoke checklist

Run this checklist against the live deployment URL in a desktop browser with the developer console and Network panel visible. You can also use it against a local production build (`npm run build && npm run preview`).

- [ ] The live URL loads and the hydration overlay appears, advances through the hydration stages to 100%, and disappears when the database is ready.
- [ ] The superbug hub graph renders automatically on first load and shows five hub pathogens, each with its resistance genes and drug classes.
- [ ] Type a term such as `KPC` into the search box and confirm results replace the canvas; press Enter and confirm the search runs immediately.
- [ ] Try each preset (Superbug Hubs, Carbapenem Resistance, Efflux Pumps) and confirm it replaces the canvas with matching results.
- [ ] Turn **Priority pathogens only** off and confirm non-priority species can appear in results.
- [ ] Select a resistance gene such as KPC-2 and note the drawer's "Matching current filters: M of N". Set **Min prevalence** to `0% (all)` and enable **Include strict variants**; confirm M reaches its maximum here (strict-variant hits are a superset of perfect hits). Canvas results are capped (40/50/80 rows, ranked by prevalence), so the number of edges on the canvas does not necessarily grow.
- [ ] Change **Min prevalence** through `0.25%`, `1%`, and `5%` and confirm the matching counts and canvas results narrow as the threshold increases.
- [ ] Double-click a node and confirm its neighbors merge into the existing graph without moving the current nodes. Expanding a busy node (e.g. *Klebsiella pneumoniae*) shows an info banner that more neighbors exist; the same happens with the drawer's **Expand Neighbors** button.
- [ ] Click a node and confirm the inspector drawer opens with its label badge, name, properties, neighbor counts, matching count, and (for genes and pathogens) the prevalence breakdown table. Missing prevalence values render as `—`, and a resistance gene's ARO accession opens its CARD page in a new tab.
- [ ] Open KPC-2's drawer and confirm it shows the **Mobile resistance (plasmid-borne)** badge.
- [ ] Confirm plasmid-borne `HARBORS` edges are styled distinctly (purple, thicker) and appear in the canvas legend separately from ordinary `HARBORS` edges.
- [ ] With the drawer open, change a filter and confirm the drawer stays open when the node remains and its counts and breakdown refresh.
- [ ] Use the fit, zoom in, zoom out, and clear canvas controls and confirm they operate on the current graph.
- [ ] Toggle the theme, reload the page, and confirm the selected theme persists.
- [ ] After a search, preset, filter change, or expansion, confirm the telemetry badge shows the last query's `elapsed_ms` with one decimal place.
- [ ] Confirm the browser console shows no errors and no unhandled promise rejections occur.

Developer tools checks:

- [ ] In the Network tab, the `.wasm` request returns status 200 with `Content-Type: application/wasm`.
- [ ] In the Network tab, `data/amr_seed.json` returns status 200.
- [ ] In the Console, the `[amr] seed fetch … ms, hydration … ms, interactive … ms` timing line appears after hydration completes. Record these values in the root README's Performance table.
