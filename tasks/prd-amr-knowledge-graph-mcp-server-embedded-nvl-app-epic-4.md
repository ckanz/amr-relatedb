# PRD: AMR Knowledge Graph MCP Server & Embedded NVL App (Epic 4)

## Overview

The repository currently ships one surface: a zero-backend React + Relate WASM + NVL explorer deployed to GitHub Pages. This epic adds a second surface from the same codebase: a local MCP server (`mcp/server.py`, Python `mcp` SDK + native `relate-db`) that reads a persistent `etl/output/amr.rl`, exposes read-only AMR tools returning citation-rich Markdown plus NVL-ready `structuredContent`, and serves a single-file MCP App widget (`ui://amr-graph-explorer/widget.html`) that renders the same `GraphCanvas` and `InspectorDrawer` inside a sandboxed AI-chat iframe — with no Relate WASM and no `amr_seed.json` in the widget bundle.

The behaviour of the existing standalone app must not change. CI must stay offline and run against synthetic fixtures; CARD-derived data (`amr_seed.json`, `amr.rl`) is never committed.

## Goals

- Provide a repeatable CLI that materializes `etl/output/amr.rl` from `amr_seed.json` using native `relate-db`.
- Make `GraphCanvas` and `InspectorDrawer` reusable in an iframe by injecting data, selection, expansion and inspector loaders as props.
- Ship a single-file `frontend/dist-mcp/mcp-widget.html` with zero `.wasm`, zero seed fetch, and no external `/assets/` references.
- Expose read-only AMR query helpers that return both cited Markdown and `GraphData` matching `frontend/src/types/amr.ts`, with perfect vs. strict-variant null semantics preserved end to end.
- Register a standards-compliant stdio MCP server with one `ui://` resource and four tools (`visualize_resistance_pathway`, `search_amr_graph`, `query_amr_cypher`, app-only `expand_node`).
- Enforce all of the above in CI and document Claude Desktop, VS Code and OpenCode setup.

## Quality Gates

These commands must pass for every user story. They are repo-wide, per the chosen option (1A). Run them from the repository root; the frontend is a standalone npm project (not yarn).

- `python3 -m py_compile etl/*.py mcp/*.py` — Python syntax (before `mcp/` exists, run against `etl/*.py` only)
- `python3 -m pytest etl/ -q` — ETL tests
- `python3 -m pytest etl/tests/test_build_relate_db.py -q` — relate-dependent builder test, which must execute rather than skip after installing `relate-db==1.2.0`
- `python3 -m pytest mcp/ -q` — MCP tests (skip only while `mcp/` does not exist yet; mandatory from US-004 onward)
- `cd frontend && npm run typecheck` — TypeScript
- `cd frontend && npm run lint` — ESLint
- `cd frontend && npm run test` — Vitest
- `cd frontend && npm run build` — standalone production build (includes `tsc -b`)
- `cd frontend && npm run build:mcp` — single-file MCP widget build (from US-003 onward)
- `cd frontend && npm run budgets` — existing size budgets must keep passing

UI verification is automated only (1bA): Vitest tests plus the `build:mcp` artifact assertions. Do not add browser, `dev-browser`, MCPJam or manual chat steps to story acceptance criteria; the human checklist lives in `README.md` only.

Use `python3` locally (this environment has no `python` binary); CI uses `python` after `actions/setup-python`, which is equivalent.

## User Stories

### US-001: Persistent `amr.rl` builder script
As a maintainer, I want a repeatable CLI that builds `etl/output/amr.rl` from `amr_seed.json` so the MCP server can query the full CARD graph without a browser or WASM.

**Acceptance Criteria:**
- [ ] `etl/build_relate_db.py` accepts `--input` (default `frontend/public/data/amr_seed.json`), `--output` (default `etl/output/amr.rl`), `--batch-size` (default `5000`) and `--force`, documented by `--help`.
- [ ] The builder depends only on `relate-db` (import name `relate`); it must not import the browser app, Node, or `@relate/relate-wasm`.
- [ ] Schema matches ETL-007 exactly: `:Pathogen {id,name,isPriority,geneCount}`, `:ResistanceGene {id,aroAccession,name,geneFamily,cvtermId,shortName,modelIds,modelNames,modelTypes}`, `:DrugClass {id,name}`, `:Mechanism {id,name}`; `HARBORS` with all 12 prevalence properties (6 perfect + 6 strict variant), `CONFERS_RESISTANCE_TO`, `USES_MECHANISM`. No new labels, relationship types or properties.
- [ ] Statement definitions and gene-row flattening are extracted into `etl/relate_schema.py`, used by both `build_relate_db.py` and `etl/verify_with_relate.py`; `python3 etl/verify_with_relate.py` keeps its current output and exit codes.
- [ ] The builder creates missing parent directories, writes to `<output>.tmp.rl`, closes the connection, then `os.replace`s onto the final path; the temp file is removed on failure.
- [ ] An existing output file without `--force` exits non-zero without modifying it; `--force` rebuilds from scratch (no stale nodes/edges).
- [ ] Missing `relate` exits non-zero with an actionable message naming `pip install relate-db==1.2.0`; a missing input seed also exits non-zero with an actionable message. Once US-004 creates `mcp/requirements.txt`, the documentation may instead recommend `pip install -r mcp/requirements.txt`.
- [ ] Success prints node and relationship counts plus the final path and exits 0.
- [ ] `.gitignore` explicitly ignores `etl/output/` (keeping the existing `*.rl` rule).
- [ ] `etl/tests/test_build_relate_db.py` uses `pytest.importorskip("relate")`, `tmp_path`, and `frontend/src/db/__tests__/fixtures/seed.fixture.json`; asserts 3/4/3/2 nodes, 4/6/4 relationships, and KPC-2 (`gene_aro3002312`) `perfectPct == 12.38` / `strictVariantPct == 12.41`.
- [ ] The same test reopens the output with `relate.connect(str(output), read_only=True)` and asserts a `CREATE` statement raises, proving the file is self-contained and writable only when requested.
- [ ] A second build without `--force` fails; with `--force` succeeds.
- [ ] The builder test is run after installing `relate-db==1.2.0` and must execute rather than skip; a skipped `pytest.importorskip` result is not sufficient verification for this story.
- [ ] `etl/README.md` documents the command and that `etl/output/` is untracked.

### US-002: Decouple shared components from Relate WASM and app-level stores
As a widget developer, I want `GraphCanvas` and `InspectorDrawer` to receive graph state, expansion and inspector loaders as props so the same components run inside an MCP App iframe without `@relate/relate-wasm`.

**Acceptance Criteria:**
- [ ] `NodeDetails`, `PrevalenceBreakdown` and `PrevalenceBreakdownRow` move to `frontend/src/types/inspector.ts`; `frontend/src/db/queries.ts` imports and re-exports them so existing imports still compile.
- [ ] `frontend/src/types/inspector.ts` exports `InspectorLoaders` with `loadDetails(nodeId, label, filters)` and `loadBreakdown(nodeId, label, filters, limit)` returning the current `db/queries.ts` types.
- [ ] `frontend/src/db/inspectorLoaders.ts` exports `relateInspectorLoaders` delegating to `getNodeDetails` and `getPrevalenceBreakdown`.
- [ ] `InspectorDrawer` requires a `loaders: InspectorLoaders` prop, removes its runtime imports of `../db/queries` (type-only imports allowed), and keeps current loading, refresh-without-flash, error and empty states.
- [ ] `useNodeExpansion(graphState, filters, onQueryElapsed, fetchNeighborhood)` takes a required fourth fetcher typed as `(nodeId, label, filters, limit) => Promise<GraphQueryResult>`, removes runtime imports of `db/queries` (type-only imports are allowed and erased from the bundle), and keeps truncation, error and stale-result generation behavior. The hook continues deriving `limit` from `queryLimits(filters.maxNodes).expansion` and passes all four arguments to the fetcher.
- [ ] `frontend/src/App.tsx` passes `relateInspectorLoaders` and `expandNodeNeighborhood`; standalone UI, Cypher and results are byte-for-byte unchanged.
- [ ] `frontend/eslint.config.js` adds a `no-restricted-imports` override for `src/components/**` banning `@relate/relate-wasm`, `**/db/relateClient` and `**/db/queries` (imports of `../db/inspectorLoaders` and types are allowed).
- [ ] `frontend/src/components/__tests__/InspectorDrawer.test.tsx` uses fake loaders and asserts rendered details, the loading state, and the error state when a loader rejects.
- [ ] `frontend/src/hooks/__tests__/useNodeExpansion.test.ts` asserts the injected fetcher receives the node id, label, filters and tier-derived limit, that returned data is merged, and that a rejected fetcher surfaces the error; the truncation notice names the same limit passed to the fetcher.
- [ ] `npm run build`, `npm run test`, `npm run typecheck` and `npm run budgets` pass with no standalone behavior change.

### US-003: MCP App widget entry point and single-file build
As an AI chat user, I want an interactive NVL graph rendered inline from tool results so I can explore AMR pathways and inspect nodes without leaving the conversation.

**Acceptance Criteria:**
- [ ] `frontend/package.json` adds `@modelcontextprotocol/ext-apps@^2.0.4` (dependency) and `vite-plugin-singlefile@^2.3.4` (devDependency); `package-lock.json` is updated.
- [ ] `frontend/mcp-widget.html` is a minimal shell containing `<div id="root"></div>` and `<script type="module" src="/src/mcp-widget.tsx"></script>`.
- [ ] `frontend/src/mcp-widget.tsx` calls `useApp({ appInfo: { name: 'amr-graph-explorer', version: <frontend package version> }, capabilities: {}, onAppCreated })`, plus `useHostStyles(app)` and `useDocumentTheme()`; the resolved theme is applied to the root element.
- [ ] `onAppCreated` assigns `app.ontoolresult` before the connection handshake completes (no late `useEffect`); the handler validates `structuredContent`, replaces widget graph state with `structuredContent.graph`, and ignores results without a valid graph.
- [ ] The widget renders only `GraphCanvas` + `InspectorDrawer` (no `ExplorerSidebar`, `TopNavBar`, filter controls or query presets) and sizes the canvas to the full iframe height.
- [ ] The widget satisfies the current `GraphCanvasProps` contract explicitly: it owns `useGraphState`, selection, layout and display state; passes `filters = { ...DEFAULT_QUERY_FILTERS, ...structuredContent.filters, maxNodes: 100 }` so tool filters are respected without losing the required tier field, plus `isReady`, `graphState`, the injected `expansion`, `layout`, `onLayoutChange`, and `displayOptions` based on `DEFAULT_GRAPH_DISPLAY_OPTIONS`. It starts with `layout: 'hierarchical'` for a pathway-first left-to-right view while retaining the existing layout switcher.
- [ ] `frontend/src/mcp-widget.tsx` imports `@neo4j-ndl/base/lib/neo4j-ds-styles.css` plus the shared graph/inspector styles (`App.css` or an extracted equivalent) and the root-sizing CSS needed by the iframe; Needle/NVL components are not rendered unstyled and theme tokens are not duplicated.
- [ ] A node click opens the inspector and calls `app.updateModelContext({ content: [{ type: 'text', text: ... }] })` with the selected node's label, name and id.
- [ ] The injected widget neighborhood fetcher calls `app.callServerTool({ name: 'expand_node', arguments: { nodeId, limit, priorityOnly: filters.priorityOnly, minPrevalence: filters.minPrevalence, includeStrictVariants: filters.includeStrictVariants } })` using the limit and filters supplied by `useNodeExpansion`, adapts the result to `GraphQueryResult`, and merges the returned graph; failures appear in the existing expansion error UI and truncation text names the actual requested limit.
- [ ] Inspector data is served by widget `InspectorLoaders` built from the last `structuredContent.nodeDetails` and `structuredContent.prevalence`; selecting a node absent from those payloads shows the existing empty/unavailable state rather than throwing or querying. The widget imports no `db/queries`, `db/relateClient` or `@relate/relate-wasm` and executes no Cypher.
- [ ] `frontend/vite.mcp.config.ts` uses `react()` + `viteSingleFile()`, `base: './'`, `build.outDir: 'dist-mcp'`, `build.rollupOptions.input: 'mcp-widget.html'`; `tsconfig.node.json` includes the file and `eslint.config.js` global ignores include `dist-mcp`.
- [ ] The MCP Vite config explicitly handles NVL's `HierarchicalLayout.worker` chunk: inline it as a self-contained Blob/data URL or configure a build transform that emits no external worker while preserving the synchronous hierarchical fallback. Runtime `disableWebWorkers` alone is not accepted as proof because Vite can still emit the worker asset.
- [ ] `"build:mcp": "vite build --config vite.mcp.config.ts && node scripts/check-mcp-bundle.mjs"`.
- [ ] `frontend/scripts/check-mcp-bundle.mjs` asserts `dist-mcp/mcp-widget.html` exists, is the only emitted file, contains no `src="/`, `href="/` or `/assets/` reference, contains no external `HierarchicalLayout.worker` reference or worker chunk, contains no `amr_seed.json`, no `@relate/relate-wasm`/`relate_bg.wasm` reference, and is at most 5 MiB.
- [ ] `.gitignore` ignores `frontend/dist-mcp/`.
- [ ] `frontend/src/mcp/__tests__/mcpWidget.test.tsx` mocks the host bridge and asserts: a tool result hydrates nodes/rels; `GraphCanvas` receives the required filters/layout/display props including `maxNodes: 100` and initial `hierarchical` layout; click calls `updateModelContext`; double-click calls `callServerTool` with `expand_node` and the injected limit and filters and merges neighbors; a result without `structuredContent` leaves the empty state intact.
- [ ] `npm run build:mcp` succeeds from a clean checkout without `amr_seed.json`.

### US-004: AMR query layer and citation formatter (`mcp/queries.py`)
As an MCP tool author, I want read-only Cypher helpers that return both cited Markdown and NVL-ready graph data so text-only hosts and the widget get the same answers.

**Acceptance Criteria:**
- [ ] `mcp/queries.py` exposes `connect_readonly(db_path)`, `search_amr_entities`, `get_resistance_pathway`, `expand_node_neighbors`, `run_readonly_cypher`, `to_graph_data` and a `QueryResult` dataclass.
- [ ] Cypher is hand-mirrored from the current TypeScript sources, with a module comment naming `frontend/src/db/queries.ts` (search and neighborhoods), `frontend/src/db/browseQueries.ts` (strict resistance pathways), `frontend/src/db/filters.ts` (active prevalence and plasmid semantics), and `frontend/src/db/queryLimits.ts` (browser budget concepts). Parity covers `PATHWAY_MATCH`, the `activePrevalence` CASE, `harborsFilter`, `includeStrictVariants`, search `PATHWAY_ORDER` (active prevalence DESC, p.name, g.name, d.name), strict-pathway ordering (active prevalence DESC, g.name, g.id), limiting distinct pathway rows before `OPTIONAL MATCH` on mechanisms, the plasmid filter (`activePlasmidPct > 0`), and the direct vs. gene-hub neighborhood split.
- [ ] Default MCP filters are `priorityOnly=true`, `minPrevalence=0.25`, `includeStrictVariants=false`; every query function accepts overrides. MCP does not add `maxNodes` to its public filter contract: tool-specific limits are independent of the browser tiers, while the widget supplies `DEFAULT_QUERY_FILTERS.maxNodes` locally for shared component props.
- [ ] `QueryResult` carries `markdown`, `graph`, `node_details`, `prevalence`, `truncated`, `elapsed_ms`.
- [ ] `graph` matches `frontend/src/types/amr.ts`: `nodes[{id: str, label, properties}]`, `rels[{id: f"{from}|{type}|{to}", from, to, type, properties}]`; labels restricted to `Pathogen`, `ResistanceGene`, `DrugClass`, `Mechanism`.
- [ ] `to_graph_data` normalizes native `relate` values (objects or mappings) into the wire shape (`kind`, numeric ids, `labels`, `properties`, `start_node`, `end_node`, `type`), maps numeric ids to domain `properties.id`, dedupes, and drops unresolvable endpoints or unknown labels.
- [ ] `search_amr_entities` matches pathogen, gene, drug class and mechanism names case-insensitively and respects filters and `limit`.
- [ ] `get_resistance_pathway` accepts optional `pathogen`, `gene`, `drugClass` (id or case-insensitive substring), optional `plasmid_only`, filters and `limit`; an empty match returns an empty graph and Markdown stating that nothing matched and which filters applied.
- [ ] `expand_node_neighbors` returns the same ranked 1-hop neighborhood semantics as the standalone app for all four labels and accepts an explicit `limit`; the MCP server's default of 25 is independent of the browser's `maxNodes` expansion tiers, and the widget passes through the limit requested by `useNodeExpansion`.
- [ ] `run_readonly_cypher` rejects write/DDL keywords (`CREATE`, `MERGE`, `DELETE`, `DETACH`, `SET`, `REMOVE`, `DROP`, `LOAD CSV`, `FOREACH`, `CALL`, `ALTER`, `INDEX`, `CONSTRAINT`) outside string literals and comments, rejects multiple statements, caps returned rows at 1000, and executes on a connection opened with `read_only=True`.
- [ ] `null` prevalence stays `None` in `graph`/`structuredContent` and renders as `—` in Markdown; it is never coerced to `0`, `0.0`, `""` or omitted.
- [ ] Markdown tables include pathogen, gene (name + ARO link), drug class, active prevalence, plasmid %, chromosome %, WGS %, genomic-island % and source; links are `https://card.mcmaster.ca/aro/<digits>` only for valid `ARO:<digits>` accessions; percentages use the stored percent units (e.g. `12.38%`), not rescaled; a caveat line distinguishes `perfectPct` from `strictVariantPct`.
- [ ] `mcp/requirements.txt` pins `mcp==2.3.0`, `relate-db==1.2.0`, `pytest>=8,<9`.
- [ ] `mcp/tests/conftest.py` builds a synthetic `.rl` in `tmp_path` from `frontend/src/db/__tests__/fixtures/seed.fixture.json` using `etl/build_relate_db.py` helpers, opens it read-only, and reuses it across tests.
- [ ] `mcp/tests/test_queries.py` asserts: default filters exclude C. freundii–OXA-48 (`priorityOnly`) and E. coli–KPC-2 (`perfectPct` is null); `priorityOnly=false` includes C. freundii–OXA-48; `includeStrictVariants=true` includes E. coli–KPC-2 at `3.2`; the null `perfectPct`/`perfectPlasmidPct` values remain `None`.
- [ ] `mcp/tests/test_queries.py` asserts `run_readonly_cypher` rejects `CREATE (n:Pathogen {id:'x'})` with a `ReadOnlyQueryError` (or equivalently named) exception and allows `MATCH (p:Pathogen) RETURN p.name`.
- [ ] Root `pyproject.toml` sets `pythonpath = ["etl", "mcp"]` and `testpaths = ["etl", "mcp"]`; `pytest mcp/ -q` passes.
- [ ] `mcp/` contains no `__init__.py` (a regular package named `mcp` would shadow the installed MCP SDK); tests import `queries`, not `mcp.queries`.

### US-005: MCP server, tools and `ui://` resource
As an AI host, I want a standards-compliant local MCP server that exposes AMR tools and serves the interactive widget so users get cited answers plus a live graph.

**Acceptance Criteria:**
- [ ] `mcp/server.py` runs over stdio by default via `python3 mcp/server.py`; no HTTP transport, auth, network calls or filesystem writes at runtime.
- [ ] Env vars `AMR_DB_PATH` (default `<repo>/etl/output/amr.rl`) and `AMR_WIDGET_PATH` (default `<repo>/frontend/dist-mcp/mcp-widget.html`) are resolved from the repo root; if either is missing, startup fails with a message naming the path and the exact setup commands (`python3 etl/build_relate_db.py`, `cd frontend && npm run build:mcp`).
- [ ] The database is opened with `read_only=True`; the process never exposes a write path.
- [ ] Resource `ui://amr-graph-explorer/widget.html` is registered; `resources/read` returns the widget file text with `mimeType` exactly `text/html;profile=mcp-app`.
- [ ] Model-visible tools: `visualize_resistance_pathway`, `search_amr_graph`, `query_amr_cypher`. Each description states filter defaults, `null` prevalence semantics and ARO citation behaviour.
- [ ] `visualize_resistance_pathway` declares `_meta.ui.resourceUri = "ui://amr-graph-explorer/widget.html"` verbatim, with args `pathogen`, `gene`, `drugClass` (optional, at least one required), `plasmidOnly=false`, `priorityOnly=true`, `minPrevalence=0.25`, `includeStrictVariants=false`, `limit=40` (max 100).
- [ ] `search_amr_graph` returns Markdown only (type, name, id, ARO link for genes, priority flag for pathogens), has no graph-bearing `structuredContent`, and has no `_meta.ui.resourceUri`.
- [ ] `query_amr_cypher` takes `cypher` plus optional `params`, documents the read-only guard, and returns Markdown plus `structuredContent.graph` whenever the result contains nodes or relationships; `filters` and `truncated` are included, while `nodeDetails`/`prevalence` are included only when applicable.
- [ ] App-only tool `expand_node({ nodeId, limit = 25, priorityOnly = true, minPrevalence = 0.25, includeStrictVariants = false })` declares `_meta.ui.visibility = ["app"]` and is not offered to the model; explicit limits and filters supplied by the widget are honored and reflected in `structuredContent.filters`.
- [ ] `visualize_resistance_pathway` and app-only `expand_node` return non-empty Markdown plus `structuredContent` with `graph`, `nodeDetails`, `prevalence`, `filters`, and `truncated`; details/prevalence may be null or empty when not applicable, but the keys remain present for the widget.
- [ ] Every successful tool result has non-empty Markdown with the perfect/strict-variant caveat. ARO links are included for resistance genes present in that result; pathogen-only, drug-class-only, empty, and error results are not required to contain an ARO URL.
- [ ] Unknown entities, invalid Cypher and missing nodes produce `isError: true` results with actionable messages; the server never crashes.
- [ ] `mcp/tests/test_server.py` uses an in-memory MCP client session and asserts: `tools/list` names and `_meta` values (resource URI on `visualize_resistance_pathway`, visibility `["app"]` on `expand_node`); `resources/list` + `resources/read` mime type and HTML body; `tools/call` on `visualize_resistance_pathway` text contains `https://card.mcmaster.ca/aro/3002312`; `structuredContent.graph` satisfies the node/rel contract with resolvable rel endpoints; `expand_node` for KPC-2 returns neighbors; write Cypher returns `isError`; an unknown tool name returns an error result.
- [ ] A subprocess test asserts that pointing `AMR_DB_PATH` at a missing file exits non-zero with stderr mentioning `etl/build_relate_db.py`.
- [ ] `mcp/tests/conftest.py` points `AMR_WIDGET_PATH` at a temporary stub HTML containing `<div id="root"></div>`, so server tests never depend on `npm run build:mcp`.

### US-006: CI integration and MCP documentation
As a maintainer, I want CI to enforce the MCP gates and the README to document host setup so contributors can run the server locally without guesswork.

**Acceptance Criteria:**
- [ ] `.github/workflows/ci.yml` adds an `mcp` job (ubuntu-latest, Python 3.12, pip cache keyed on `mcp/requirements.txt`) that installs `mcp/requirements.txt` and runs `python -m py_compile etl/*.py mcp/*.py` plus `python -m pytest etl/tests/test_build_relate_db.py mcp/ -q`; the relate-dependent builder test therefore executes in CI rather than being skipped in the ETL job.
- [ ] The existing `etl` job still runs `python -m py_compile etl/*.py` and `pytest etl/ -q` unchanged.
- [ ] The `frontend` job runs `npm run build:mcp` after `npm run build`; the step inherits the artifact assertions in `scripts/check-mcp-bundle.mjs`.
- [ ] CI needs no CARD downloads, no committed `amr.rl`, no `amr_seed.json` for MCP tests, and no cross-job artifact dependency; widget tests use the stub HTML from US-005.
- [ ] `README.md` gains a section `Using as an MCP Server & Interactive AI Widget` covering prerequisites, the two setup commands, and stdio-only/read-only notes.
- [ ] The section contains copy-paste configs for `claude_desktop_config.json`, VS Code `.vscode/mcp.json`, and `opencode.json`, all invoking `<repo>/mcp/server.py` with `python3` and optional `AMR_DB_PATH`/`AMR_WIDGET_PATH` env entries.
- [ ] The README states that `etl/output/amr.rl` and `frontend/dist-mcp/` stay untracked and that `amr.rl` must be rebuilt after seed changes.
- [ ] The README includes a clearly labelled manual verification checklist (MCPJam/Claude Desktop prompt about plasmid-borne carbapenem resistance in Klebsiella pneumoniae; ARO citations; host light/dark theme; click → inspector + model context; double-click → `expand_node`), marked as manual and outside agent gates.
- [ ] Every command and path in the docs matches the repository (`python3 etl/build_relate_db.py --help`, `cd frontend && npm run build:mcp`, `mcp/server.py`, `etl/output/amr.rl`, `frontend/dist-mcp/mcp-weiget.html` corrected to `mcp-widget.html`).

## Functional Requirements

- FR-1: `python3 etl/build_relate_db.py` must produce a self-contained `.rl` file at `--output` containing exactly the ETL-007 labels, relationship types and properties.
- FR-2: The builder must be idempotent when `--force` is supplied and must refuse silent overwrites otherwise.
- FR-3: The builder and `etl/verify_with_relate.py` must share one schema definition module so they cannot drift.
- FR-4: `GraphCanvas` and `InspectorDrawer` must not import `@relate/relate-wasm`, `db/relateClient` or `db/queries` at runtime.
- FR-5: `InspectorDrawer` must obtain details and prevalence exclusively through an injected `InspectorLoaders` object.
- FR-6: `useNodeExpansion` must accept an injected `(nodeId, label, filters, limit)` neighborhood fetcher and pass the tier-derived limit through; the standalone app must pass the existing `expandNodeNeighborhood`, and the widget must forward that limit and the effective tool filters to `expand_node`.
- FR-7: `useApp` must register `ontoolresult` inside `onAppCreated`, before connection, and treat `structuredContent.graph` as the sole source of widget graph data.
- FR-8: The widget must call `app.updateModelContext` on node selection and `app.callServerTool({ name: 'expand_node' })` on node double-click.
- FR-9: `npm run build:mcp` must emit exactly one file, `frontend/dist-mcp/mcp-widget.html`, containing all JS/CSS inline and no `.wasm`, `amr_seed.json`, `/assets/` reference, or external `HierarchicalLayout.worker` chunk/reference; the build must explicitly inline or eliminate the worker asset while preserving synchronous hierarchical layout.
- FR-10: The widget must not exceed 5 MiB and must be buildable without any CARD data present.
- FR-11: Python query helpers must mirror the current TypeScript Cypher semantics in `queries.ts`, `browseQueries.ts`, `filters.ts`, and `queryLimits.ts`, including `activePrevalence`, `harborsFilter`, search and strict-pathway ordering, limiting before mechanism expansion, and plasmid-only filtering.
- FR-12: Query defaults must be `priorityOnly=true`, `minPrevalence=0.25`, `includeStrictVariants=false`, overridable per call.
- FR-13: `null` prevalence must never be converted to `0` or an empty string anywhere (Cypher, Python, JSON, Markdown).
- FR-14: `run_readonly_cypher` must reject write/DDL statements lexically, reject multiple statements, and execute on a `read_only=True` connection.
- FR-15: Every successful tool result must contain non-empty Markdown with an explicit perfect vs. strict-variant caveat and `https://card.mcmaster.ca/aro/<digits>` links for resistance genes present in that result; `search_amr_graph` stays Markdown-only, while `visualize_resistance_pathway` and `expand_node` carry the full widget `structuredContent` contract.
- FR-16: The server must register `ui://amr-graph-explorer/widget.html` with `mimeType` `text/html;profile=mcp-app`.
- FR-17: `visualize_resistance_pathway` must carry `_meta.ui.resourceUri` equal to that URI; `expand_node` must carry `_meta.ui.visibility = ["app"]`.
- FR-18: `AMR_DB_PATH` and `AMR_WIDGET_PATH` must default to repo-relative paths and fail fast with actionable messages when missing.
- FR-19: The server must use stdio only; Streamable HTTP is out of scope for this epic.
- FR-20: CI must run the relate-dependent builder test, MCP Python tests, and the widget build offline, using synthetic fixtures and a stub widget HTML; the builder test must not be skipped.
- FR-21: `README.md` must document Claude Desktop, VS Code and OpenCode configuration with paths that exist in the repo.
- FR-22: The widget must satisfy the current required `GraphCanvasProps` (`filters`, `isReady`, `graphState`, `expansion`, `layout`, `onLayoutChange`, `displayOptions`) and load Needle plus shared graph/inspector styles without changing the standalone component defaults.

## Non-Goals

- Streamable HTTP or SSE transport, remote hosting, authentication, multi-user sessions (stdio only; HTTP is a follow-up).
- Any write tool or mutation path against `amr.rl`; the database stays read-only.
- Shipping `amr.rl`, `amr_seed.json`, or any CARD-derived data in git or in the widget bundle.
- Reusing the full explorer chrome in the widget (sidebar, top nav, filter controls, preset queries).
- Custom user theme picker or per-component theme overrides; only host light/dark following.
- Shared Cypher code generation between TypeScript and Python; the Python layer is a hand-mirror with a pointer comment.
- Natural-language-to-Cypher generation, query planning, or result caching beyond a per-request row cap.
- Changes to the standalone app's UI, queries, routing, deployment or bundle budgets.
- Browser/E2E automation of the MCP iframe; verification is Vitest plus build-artifact assertions.
- Splitting MCP-003 into two stories; the plan's six-story granularity is retained.
- Publishing the server to a registry or packaging it for `uvx`/`pipx`.

## Technical Considerations

- **Toolchain reality:** `frontend/` is a standalone npm project (Node 22, Vite 8, Vitest 5). CI already has `etl` and `frontend` jobs; `deploy` depends on both. Add `mcp` alongside them.
- **Pinned versions verified against registries:** `mcp==2.3.0` (Python >= 3.10), `relate-db==1.2.0`, `@modelcontextprotocol/ext-apps@2.0.4` (exports `useApp`, `useHostStyles`, `useDocumentTheme`, `onAppCreated`, `app.ontoolresult`, `app.callServerTool`, `app.updateModelContext`), `vite-plugin-singlefile@2.3.4`.
- **relate-db semantics:** `relate.connect(path, read_only=True)` refuses writes and checkpoints; writable opens hold a single-writer lease, so the builder must close before the server opens. `read_only=True` is the authoritative write barrier behind the lexical Cypher guard.
- **Import shadowing hazard:** the top-level directory `mcp/` must not contain `__init__.py`; a regular package named `mcp` would shadow the installed MCP SDK. Put `mcp` on `pytest`'s `pythonpath` and import helpers as `queries`.
- **Bundle purity:** `db/queries.ts` imports `db/relateClient.ts`, which statically imports `@relate/relate-wasm`. Any runtime import of `db/queries` from the widget graph pulls WASM glue into the single-file HTML. US-002's loader injection and lint ban exist precisely to keep that edge out.
- **Current shared-component contract:** the full-graph epic added required `layout`, `onLayoutChange`, and `displayOptions` props to `GraphCanvas`, and `QueryFilters` now requires `maxNodes`. The widget must supply these explicitly with local defaults, pass the expansion limit through its injected fetcher, and import Needle plus shared graph/inspector styles; adding loader injection alone is not sufficient.
- **Worker asset risk:** the normal Vite build emits `HierarchicalLayout.worker-*.js` even when runtime workers are disabled. `vite-plugin-singlefile` does not reliably inline worker chunks, so `vite.mcp.config.ts` needs an explicit inline/elimination strategy and the artifact check must reject any external worker file or reference.
- **Current query sources:** search and neighborhood semantics live in `queries.ts`, strict pathway behavior in `browseQueries.ts`, active prevalence/plasmid helpers in `filters.ts`, and browser budgets in `queryLimits.ts`. The Python hand-mirror must reference all four rather than treating `queries.ts` as the only source of truth.
- **Builder-test coverage:** `pytest.importorskip("relate")` hides the builder test in the existing ETL job. The MCP job installs `relate-db`, so it must explicitly run `etl/tests/test_build_relate_db.py` alongside `mcp/` tests.
- **Wire-format parity risk:** native `relate` Python results may not match the WASM `kind: node|relationship` envelope. `to_graph_data` must normalize both object and mapping access, and tests must pin the contract before the server depends on it.
- **WebGL in iframes:** `GraphCanvas` switches to WebGL above `CANVAS_NODE_LIMIT`. Keep widget limits small (default 40, max 100) so the canvas renderer is used; the existing `onWebGLContextLost` fallback stays as a safety net.
- **CSP / assets:** MCP App iframes deny by default and have no origin for relative `/assets/*`; hence `vite-plugin-singlefile`, `base: './'`, and the artifact check for external references.
- **Theming:** `useHostStyles(app)` applies host CSS variables/fonts; `useDocumentTheme()` returns `light|dark`. NVL itself exposes no theme option, so assert theme plumbing on the widget root, not on NVL canvas internals.
- **Story dependencies:** US-002 before US-003; US-001 before US-004; US-003 + US-004 before US-005; US-006 last. `pytest mcp/` and `npm run build:mcp` gates only become applicable at US-004 and US-003 respectively.
- **Existing gate compatibility:** `check-budgets.mjs` reads `dist/assets/*` and `dist/data/amr_seed.json`; `dist-mcp/` is separate and must not be merged into `dist/`.

## Success Metrics

- A fresh checkout with only `pip install -r mcp/requirements.txt` and `npm ci` can run all gates offline (no CARD download, no `amr.rl` in git).
- `npm run build:mcp` produces one `mcp-widget.html` under 5 MiB with zero `.wasm`, zero `amr_seed.json`, zero `/assets/` references, and no external hierarchical worker asset.
- `pytest etl/tests/test_build_relate_db.py -q` executes without skipping, and `pytest mcp/ -q` covers tool metadata, resource mime type, text citations, graph contract, null prevalence and write rejection, all on synthetic fixtures.
- The standalone app's tests, build, budgets and smoke preview remain unchanged and green.
- A maintainer following the README can point Claude Desktop, VS Code and OpenCode at `mcp/server.py` and obtain an inline graph whose text cites `https://card.mcmaster.ca/aro/<digits>` and whose inspector matches queries by click and double-click.
- `null` prevalence values survive the full pipeline (Cypher → Python → JSON → widget/Markdown) as missing, never as `0`.

## Open Questions

- Should the widget expose a "plasmid-only" toggle later, or is server-side filtering via tool arguments sufficient for v1? (Deferred; current scope is filter-arg only, no widget controls.)
- Should `query_amr_cypher` later accept a `visualize: bool` flag that always attaches `_meta.ui.resourceUri`, or stay text-first with graph data attached opportunistically? (Current scope: graph attached whenever nodes/rels are returned, no UI binding.)
- Do we want a size/row budget for `structuredContent` (e.g. reject results above N nodes) once real CARD data is used, or rely on the tool `limit` arguments? (Current: `limit` defaults/max plus the 1000-row cap for ad-hoc Cypher.)
- Is a Streamable HTTP transport needed for ChatGPT-style clients in a follow-up epic, and would it require auth or origin restrictions?