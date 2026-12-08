# AMR Graph Explorer

Explore antimicrobial resistance (AMR) networks locally in your browser or inline inside AI coding assistants—powered by **Relate** (WebAssembly & Python openCypher engine), **Neo4j Visualization Library (NVL)**, and the **Comprehensive Antibiotic Resistance Database (CARD)**.

- **Zero-backend Web App:** Hydrates the entire ~6,900-node CARD knowledge graph in-browser via `@relate/relate-wasm`. No data leaves your device.
- **Pathogen-Centric Canvas & Atlas:** Compare 1–6 superbugs side-by-side with pinned anchors, gene-family clustering, plain-English layer toggles, and a small-multiples Atlas grid.
- **Embedded MCP Server:** Exposes read-only graph tools and an interactive NVL UI widget to Claude Desktop, VS Code, OpenCode, and other MCP hosts.

---

## Quickstart

### Option A: Instant Demo (Zero Network / Synthetic Fixture)
Try the UI immediately using the bundled synthetic fixture—no Python or CARD download required:

```bash
cd frontend
npm ci
npm run dev
```

### Option B: Full CARD Dataset (Web App + MCP Server)
Zero raw or derived CARD data is stored in Git. Build the full dataset locally in three commands:

```bash
# 1. Install Python dependencies (Python 3.11+)
python3 -m pip install -r mcp/requirements.txt

# 2. Download CARD data and build the browser seed + local Relate DB
python3 etl/fetch_card.py
python3 etl/build_amr_seed.py
python3 etl/build_relate_db.py --force

# 3. Launch the Web Explorer (and/or build the single-file MCP widget)
cd frontend
npm ci
npm run build:mcp
npm run dev
```

---

## Graph Schema

Every node and relationship drawn on the canvas maps 1:1 to records stored in Relate:

```text
(:Pathogen)-[:HARBORS {perfectPct, plasmidPct, ...}]->(:ResistanceGene)
(:ResistanceGene)-[:CONFERS_RESISTANCE_TO]->(:DrugClass)
(:ResistanceGene)-[:USES_MECHANISM]->(:Mechanism)
```

---

## Using the MCP Server

Build the widget bundle once (`cd frontend && npm run build:mcp`) and build the database (`python3 etl/build_relate_db.py --force`), then point any MCP client at `mcp/server.py`:

```json
{
  "mcpServers": {
    "amr-graph": {
      "command": "python3",
      "args": ["/absolute/path/to/amr-relatedb/mcp/server.py"]
    }
  }
}
```

### Available Tools
| Tool | Description |
| :--- | :--- |
| `compare_pathogens` | Compare 1–6 pathogens side-by-side with pinned anchors and shared plasmid bridges *(renders NVL UI widget)*. |
| `visualize_resistance_pathway` | Trace genes and mechanisms connecting a pathogen and/or drug class *(renders NVL UI widget)*. |
| `expand_node` | Expand neighbors around any node ID *(renders NVL UI widget)*. |
| `search_amr_graph` | Search pathogens, resistance genes, drug classes, and mechanisms by name or ARO accession. |
| `query_amr_cypher` | Execute validated, read-only openCypher queries against the local Relate database. |

---

## Repository Structure

| Directory | Purpose |
| :--- | :--- |
| `frontend/` | React + TypeScript + Needle + NVL web app and single-file MCP widget (`frontend/README.md`). |
| `etl/` | Offline CARD downloader, deterministic JSON seed builder, and `.rl` database builder (`etl/README.md`). |
| `mcp/` | Python FastMCP server exposing read-only Relate queries and embedded NVL UI resources. |

---

## Quality Gates

```bash
# Python (ETL & MCP)
python3 -m pytest etl/ mcp/ -q

# Frontend & Public Compliance
cd frontend
npm run compliance:check
npm run typecheck
npm run lint
npm test
npm run build
npm run build:mcp
npm run budgets
npm run smoke:preview
```

---

## Licensing & Attribution

- **Source Code (`GPL-3.0-only`):** This repository's source code is licensed under the GNU General Public License v3.0 (see [`LICENSE`](./LICENSE)), compatible with `@neo4j-ndl/*` (GPL-3.0) and `@relate/relate-wasm` / `relate-db` (Apache-2.0).
- **CARD Data Terms (Not Redistributed Here):** No raw or derived CARD datasets are stored in this repository. When you run `etl/fetch_card.py`, you download data directly from [McMaster University's CARD](https://card.mcmaster.ca/):
  - **CARD Ontologies** (ARO accessions, gene names, drug classes, mechanisms) are licensed by McMaster University under **CC-BY 4.0**.
  - **Non-ontology CARD materials** (including Resistomes & Variants prevalence tables) are provided free for academic and non-commercial use; commercial use or reproduction requires prior permission from McMaster University.
  - Please cite: *Alcock et al. (2023), CARD 2023: expanded curation, support for machine learning, and resistome prediction at the Comprehensive Antibiotic Resistance Database. Nucleic Acids Research, 51(D1), D690–D699.*
- **Trademarks & Non-Endorsement:** *CARD* and *Comprehensive Antibiotic Resistance Database* are registered trademarks of McMaster University. This is an independent open-source project unaffiliated with and not sponsored or endorsed by McMaster University, and is not an official commercially supported Neo4j product.
