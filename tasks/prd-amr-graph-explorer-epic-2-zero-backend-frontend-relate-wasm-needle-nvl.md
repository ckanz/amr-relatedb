# PRD: AMR Graph Explorer — Epic 2: Zero-Backend Frontend (Relate WASM + Needle + NVL)

## Overview
Build the React + TypeScript frontend in `frontend/` that runs a Cypher graph database in the browser via `@relate/relate-wasm`. The app hydrates it with the **complete, lossless** CARD graph from `frontend/public/data/amr_seed.json` (produced by Epic 1) and presents an interactive AMR Knowledge Graph explorer using Neo4j NVL for visualization and Needle for UI components. There is no backend server: everything runs client-side and deploys as static files (GitHub Pages in Epic 3).

**Keep all the data in Relate, filter in Cypher.** The database holds every pathogen, gene, drug class, mechanism, and prevalence value. Focusing the view on priority pathogens, a minimum prevalence, or perfect vs. strict-variant hits is done at query time with parameterized Cypher `WHERE` clauses driven by a shared `QueryFilters` contract. The ETL never does it.

This is Epic 2 of 3. **Prerequisite:** Epic 1 is complete and `frontend/public/data/amr_seed.json` exists (real data committed by ETL-006). Its schema is defined in Epic 1's "Output Schema" section (`tasks/prd-amr-graph-explorer-epic-1-offline-etl-pipeline-card-amr_seedjson.md`).

## Goals
- Scaffold a Vite + React 19 + TS app that loads the Relate WASM module correctly in dev, tests, and production
- Provide a Relate client singleton with a serialized query queue, fresh-database reset, and recovery from WASM traps
- Hydrate the full seed (~6,900 nodes, ~33,000 relationships) into a fresh database with batched `UNWIND`/`CREATE` Cypher and visible progress
- Implement typed, filter-aware query functions returning NVL-compatible graph data keyed by domain IDs
- Deliver an interactive explorer: NVL canvas, Needle top bar with search, presets and filter controls, inspector drawer with the full prevalence breakdown, legend, and loading overlay
- Verify the data layer with Vitest running the real WASM engine in Node

## Quality Gates

These commands must pass for every user story (run from `frontend/`):
- `npm run typecheck` — `tsc --noEmit` (or `tsc -b --noEmit` for project references)
- `npm run lint` — ESLint
- `npm run test` — Vitest (`vitest run --passWithNoTests`)
- `npm run build` — Vite production build

Rules for the gates:
- All four scripts are created in FE-001, so every story runs all four gates.
- Every story touching `src/db/` adds or extends Vitest tests for the behavior it introduces.
- UI stories (FE-008 to FE-012) have no automated browser check. Record the manual verification steps for the story in `.ralph-tui/progress.md`; full manual verification happens in FE-013's smoke checklist.

## Verified Library Facts (checked 2026-11-18)
Use these facts instead of guessing; read the installed packages' type definitions before coding.
- `@relate/relate-wasm@1.1.0` loading:
  - `import init, { initSync, RelateDb } from "@relate/relate-wasm"`.
  - Browser: `import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url"; await init(wasmUrl);`. Vite moves assets, so the URL must be passed explicitly.
  - Node/Vitest: `initSync({ module: fs.readFileSync(<path to relate_bg.wasm>) })` works (verified on Node 24).
- `new RelateDb()` creates an empty in-memory DB and can be called again after `init` to get a fresh, empty database without re-initializing the module.
- `db.execute(query, paramsJson | null)` is **synchronous** and returns a JSON string envelope: `{ columns, rows, stats, error, elapsed_ms, ... }`. Engine errors (parse, plan, execute) are reported in `error` as a non-null string; they do **not** throw.
- Row value shapes:
  - Nodes: `{ id: <internal int>, kind: "node", labels: string[], properties: {...} }`.
  - Relationships: `{ id: <internal int>, kind: "relationship", type?, start_node: <internal int>, end_node: <internal int>, properties: {...} }`.
  - Internal integer IDs are **not** domain IDs. Always key the UI on `properties.id`, or return explicit columns such as `a.id AS from, type(r) AS type, b.id AS to`.
- Setting a property to `null` (in `CREATE` maps or `SET`) stores nothing (standard Cypher). Comparisons against a missing property yield `null`, so `WHERE r.perfectPct >= 0` excludes edges without a perfect hit. String lists (e.g., `["2082","4469"]`) are stored as list properties; lists of maps are not supported, so use parallel lists.
- A Rust panic traps the module (JS sees `WebAssembly.RuntimeError`), and the instance is dead afterwards. Detect it with `import { isWasmTrap } from "@relate/relate-wasm/trap.js"`.
- The engine is single-threaded and does not use `SharedArrayBuffer`. **COOP/COEP cross-origin isolation headers are not required**, so do not add them.
- Measured in Node 24 on an earlier snapshot of the full lossless v4.0.2 seed (413 pathogens, 6,440 genes, 48 drug classes, 8 mechanisms; 13,252 HARBORS, 13,363 CONFERS_RESISTANCE_TO, 6,503 USES_MECHANISM). CARD later updated `aro_index.tsv` without changing the version number. The committed seed (`metadata.counts` is authoritative) has 413 pathogens, 6,458 genes, 53 drug classes, 8 mechanisms; 13,246 HARBORS, 13,686 CONFERS_RESISTANCE_TO, 6,521 USES_MECHANISM, and 3 `skippedPrevalenceAccessions`. That is about 2% more relationships, so expect similar timings. Never hard-code these counts in code or tests; read them from `metadata.counts`:
  - **Hydration:** with an index on `id` per label, a fresh DB, and `UNWIND`/`CREATE`, it takes ≈0.6 s for nodes plus ≈2.0 s for relationships (**≈2.6 s total**). `MERGE` takes ≈4.2 s. Batch size (250–2,500) makes no meaningful difference.
  - **Filtered search** (`searchSubgraph`-style, LIMIT 40): 5–45 ms. The worst case is a term with no matches and `priorityOnly = false`, at ≈190 ms (full scan).
  - **Hubs:** ≈37 ms with `priorityOnly = true` and ≈113 ms with `false`.
  - **Expansion** of a labeled node: 1–13 ms. Unlabeled `MATCH (n {id: $id})` is ≈10× slower than labeled.
  - **Detail aggregation:** ≈3 ms.
  - The filtered expansion, search, hubs, and detail queries in this PRD were executed successfully against Relate.
- `relate_bg.wasm` is 7.1 MB uncompressed.
- UI library facts:
  - `@neo4j-ndl/react@5.x` requires React ≥ 19 and peer dependencies `@neo4j-ndl/base` and `@tanstack/react-table@8.21.3`.
  - `@neo4j-nvl/react@2.x` supports React 18/19.
  - `@neo4j-nvl/base@2.1` `NvlOptions` includes `renderer` and `disableTelemetry` (usage tracking is on by default).
  - Licenses: `@neo4j-ndl/*` is GPL-3.0; `@neo4j-nvl/*` uses a custom Neo4j license (see `LICENSE.txt` in the package).
- The committed seed is 8,032,745 bytes raw (~7.7 MiB) and 418,949 bytes gzipped (~410 KiB). Fetch it once.

## Graph Model (Cypher labels, from Epic 1 JSON)
- `pathogens` → `(:Pathogen {id, name, isPriority, geneCount})`
- `genes` → `(:ResistanceGene {id, aroAccession, name, geneFamily, cvtermId, shortName, modelIds, modelNames, modelTypes})`
  - `modelIds`, `modelNames`, and `modelTypes` are parallel string lists built from the JSON `models` array.
  - A `null` `modelType` is stored as `""`.
- `drugClasses` → `(:DrugClass {id, name})`
- `mechanisms` → `(:Mechanism {id, name})`
- `harbors` → `(:Pathogen)-[:HARBORS {...}]->(:ResistanceGene)` with the 12 prevalence properties:
  - `perfectPct`, `perfectSource`, `perfectChromosomePct`, `perfectPlasmidPct`, `perfectWgsPct`, `perfectGenomicIslandPct`
  - `strictVariantPct`, `strictVariantSource`, `strictVariantChromosomePct`, `strictVariantPlasmidPct`, `strictVariantWgsPct`, `strictVariantGenomicIslandPct`
  - `null` JSON values are not stored. About half of the edges have no `perfect*` properties (strict-only hits).
- `confersResistance` → `(:ResistanceGene)-[:CONFERS_RESISTANCE_TO]->(:DrugClass)`
- `usesMechanism` → `(:ResistanceGene)-[:USES_MECHANISM]->(:Mechanism)`

## Query Filter Contract
Defined in `frontend/src/types/amr.ts` (FE-003) and used by every query that returns graph data (FE-007):
```ts
export interface QueryFilters {
  priorityOnly: boolean;          // default true: only the 9 isPriority pathogens; false = all pathogens
  minPrevalence: number;          // default 0.25 (%); 0 includes every edge that has a value for the active mode
  includeStrictVariants: boolean; // default false: threshold on perfectPct; true: threshold on strictVariantPct
}
export const DEFAULT_QUERY_FILTERS: QueryFilters = { priorityOnly: true, minPrevalence: 0.25, includeStrictVariants: false };
```
Semantics (applies to every `HARBORS` relationship a query returns or traverses):
- **Priority:** `($priorityOnly = false OR p.isPriority = true)` on the pathogen endpoint.
- **Active prevalence:** `CASE WHEN $includeStrictVariants THEN r.strictVariantPct ELSE r.perfectPct END >= $minPrevalence`.
  - Edges without a value for the active mode (e.g., strict-only edges in perfect mode) are **excluded**, even when `minPrevalence = 0`.
  - Never `coalesce` the value to 0.
- **Plasmid-borne:** under the active mode, an edge is plasmid-borne when that mode's plasmid column (`perfectPlasmidPct` or `strictVariantPlasmidPct`) is `> 0`.
- `CONFERS_RESISTANCE_TO` and `USES_MECHANISM` relationships are never filtered.
- Filter values are always passed as Cypher parameters, never interpolated.

Reference search query (verified against Relate):
```cypher
MATCH (p:Pathogen)-[r1:HARBORS]->(g:ResistanceGene)-[r2:CONFERS_RESISTANCE_TO]->(d:DrugClass)
WHERE ($priorityOnly = false OR p.isPriority = true)
  AND (CASE WHEN $includeStrictVariants THEN r1.strictVariantPct ELSE r1.perfectPct END) >= $minPrevalence
  AND (toLower(p.name) CONTAINS toLower($term)
       OR toLower(g.name) CONTAINS toLower($term)
       OR toLower(d.name) CONTAINS toLower($term))
RETURN p, r1, g, r2, d
LIMIT $limit
```

Reference expansion filter (verified against Relate):
```cypher
MATCH (n:Label {id: $id})-[r]-(m)
WITH n, r, m, CASE WHEN n:Pathogen THEN n ELSE m END AS p
WHERE type(r) <> 'HARBORS' OR (
  ($priorityOnly = false OR p.isPriority = true)
  AND (CASE WHEN $includeStrictVariants THEN r.strictVariantPct ELSE r.perfectPct END) >= $minPrevalence)
RETURN n, r, m LIMIT $limit
```

## User Stories

### FE-001: Scaffold Vite React-TS app with dependencies and scripts
**Description:** As a developer, I want a scaffolded `frontend/` Vite React-TS project with all dependencies and the four gate scripts so later stories have a working foundation.

**Acceptance Criteria:**
- [ ] `frontend/` created from the current Vite `react-ts` template (React 19) with `package.json`, `package-lock.json`, `vite.config.ts`, and `tsconfig*.json`
- [ ] Dependencies installed: `@relate/relate-wasm`, `@neo4j-nvl/react`, `@neo4j-nvl/base`, `@neo4j-ndl/react`, `@neo4j-ndl/base`, `@tanstack/react-table@8.21.3`; dev dependency `vitest`
- [ ] `package.json` scripts: `typecheck`, `lint`, `test` (`vitest run --passWithNoTests`), `build`, `preview`, `dev`
- [ ] All four gates pass on the scaffold
- [ ] Root `README.md` gains a "Frontend" section with install, dev, test, and build commands

### FE-002: Configure Vite and Vitest for the Relate WASM module
**Description:** As a developer, I want Vite and Vitest configured so the Relate WASM module loads in the browser, in production builds, and in Node tests.

**Depends on:** FE-001

**Acceptance Criteria:**
- [ ] `vite.config.ts`: `optimizeDeps.exclude` contains `@relate/relate-wasm`; `base: './'` so the build works under a GitHub Pages sub-path; no COOP/COEP headers are added
- [ ] Vitest runs in the `node` environment for `src/db/**` tests. `src/test/initRelateNode.ts` initializes the module with `initSync` from the package's `relate_bg.wasm` bytes, resolved via `createRequire`/`import.meta.resolve` rather than a hard-coded `node_modules` path
- [ ] Smoke test `src/db/__tests__/wasm.smoke.test.ts` runs `RETURN 1 AS n` against a real `RelateDb` and asserts `rows[0].n === 1` and `error === null`
- [ ] `npm run build` emits the `.wasm` asset into `dist/assets/` (verified by listing `dist/` in the story notes)

### FE-003: Domain, graph, and query-filter TypeScript types
**Description:** As a developer, I want typed interfaces in `frontend/src/types/amr.ts` for the lossless seed JSON, Relate wire results, NVL entities, and the shared query filters so downstream code is type-safe.

**Depends on:** FE-001

**Acceptance Criteria:**
- [ ] Seed types match Epic 1's "Output Schema" exactly:
  - `Pathogen` (`isPriority: boolean`, `geneCount: number`)
  - `GeneModel` (`modelId: string`, `modelName: string`, `modelType: string | null`)
  - `ResistanceGene` (`cvtermId`, `shortName`, `models: GeneModel[]`)
  - `DrugClass`, `Mechanism`
  - `HarborsEdge`: all 14 fields; every `perfect*` and `strictVariant*` field typed `number | null` or `string | null`
  - `ConfersResistanceEdge`, `UsesMechanismEdge`
  - `SeedMetadata` (including `priorityPathogens`, `counts`, `skippedPrevalenceAccessions`)
  - `AmrSeed`
- [ ] `QueryFilters` interface and `DEFAULT_QUERY_FILTERS` constant exactly as in "Query Filter Contract", plus `MIN_PREVALENCE_OPTIONS = [0, 0.25, 1, 5] as const`
- [ ] `NodeLabel` union type (`'Pathogen' | 'ResistanceGene' | 'DrugClass' | 'Mechanism'`) and `LABEL_COLORS` constant: Pathogen `#E53935`, ResistanceGene `#FB8C00`, DrugClass `#1E88E5`, Mechanism `#00897B`
- [ ] Relate wire types matching "Verified Library Facts": `RelateWireNode`, `RelateWireRelationship`, `RelateEnvelope<Row>` (`columns`, `rows`, `stats`, `error`, `elapsed_ms`), and `RelateQueryResult<Row>` (successful result with `elapsed_ms`)
- [ ] App graph types: `GraphNode` (`id` = domain ID, `label: NodeLabel`, `properties`), `GraphRel` (`id`, `from`, `to`, `type`, `properties`), and `GraphData = { nodes: GraphNode[]; rels: GraphRel[] }`
- [ ] Pure helpers in `frontend/src/db/filters.ts` with unit tests:
  - `activePrevalence(rel, filters)` returns `perfectPct` or `strictVariantPct`, or `null` when absent
  - `isPlasmidBorne(rel, filters)` checks the active mode's plasmid column `> 0`
  - `passesFilters(rel, pathogen, filters)` mirrors the Cypher semantics, including excluding missing values
- [ ] No `any` in the files

### FE-004: Relate client singleton with serialized queue, fresh-database reset, and trap recovery
**Description:** As a developer, I want `frontend/src/db/relateClient.ts` exposing a serialized `runCypher()` and a fresh-database reset so all DB access goes through one place that handles errors and recovers from WASM traps.

**Depends on:** FE-002, FE-003

**Acceptance Criteria:**
- [ ] Lazy singleton: the first use runs the module initializer once and caches a `Promise<RelateDb>`, and repeated calls reuse the same instance. The initializer is injectable (`configureRelateInit(fn)`) so tests use the Node `initSync` helper and the browser uses `init(wasmUrl)`
- [ ] Every `runCypher` call is chained off a `queueTail` promise so calls execute strictly in submission order. The tail swallows rejections (`.catch(() => {})`) so one failure does not break later calls. (The engine is synchronous, so the queue guarantees ordering and a single choke point rather than preventing interleaving.)
- [ ] `runCypher<Row>(cypher, params?)` JSON-stringifies params (or passes `null`) and parses the envelope. It throws `Error("Cypher Error: <message>")` when `error` is non-null, and otherwise returns `RelateQueryResult<Row>` including `elapsed_ms`
- [ ] `resetDatabase()` is enqueued like a query. It replaces the cached instance with a fresh `new RelateDb()` (no module re-init) and resolves once later queries will see an empty database
- [ ] When an exception satisfies `isWasmTrap(err)`:
  - the cached instance is discarded and the module is re-initialized on next use
  - the call rejects with `Error("Relate engine crashed: ...")`
  - an exported `onEngineReset(callback)` hook fires (the UI uses it to re-hydrate)
- [ ] `resetRelateForTests()` export clears the singleton
- [ ] Tests:
  - a valid query returns rows
  - an invalid query rejects with a message starting `Cypher Error:`
  - 10 simultaneous calls via `Promise.all` all resolve, with completion order matching submission order
  - a failed call followed by a valid call still succeeds
  - after creating a node and calling `resetDatabase()`, a count query returns 0

### FE-005: Fresh-database seed hydration with progress
**Description:** As a developer, I want `frontend/src/db/seedLoader.ts` to load the full `amr_seed.json` into a fresh Relate database through batched `UNWIND`/`CREATE` statements with progress callbacks, so the DB holds every source record and becomes ready without freezing the UI.

**Depends on:** FE-004

**Acceptance Criteria:**
- [ ] `loadSeed(url = import.meta.env.BASE_URL + 'data/amr_seed.json')` fetches and parses the seed, throwing a clear error on HTTP failure or malformed JSON
- [ ] `hydrateDatabase(seed: AmrSeed, onProgress?: (stage: string, pct: number) => void)` performs these steps in order:
  - calls `resetDatabase()` so every hydration starts from an empty DB (idempotent by construction)
  - creates an index on `id` for each of the four labels
  - ingests all nodes, then all relationships
- [ ] Node ingestion: `UNWIND $batch AS row CREATE (n:Label {id: row.id, name: row.name, ...})` with an **explicit key for every schema property** listed in "Graph Model":
  - `isPriority` and `geneCount` on Pathogen
  - `cvtermId`, `shortName`, and the parallel `modelIds`/`modelNames`/`modelTypes` lists on ResistanceGene
  - Never use `SET n += row`, `SET n = row`, or `CREATE (n:Label) SET n = row`
- [ ] Relationship ingestion: `UNWIND $batch AS row MATCH (a:FromLabel {id: row.from}), (b:ToLabel {id: row.to}) CREATE (a)-[r:TYPE {...}]->(b)`
  - `HARBORS` gets all 12 prevalence properties as explicit keys
  - `null` values are passed through (Relate stores nothing for them)
- [ ] Hydration uses `CREATE`, not `MERGE` (≈2.6 s vs ≈4.2 s on the full seed in Node). Uniqueness is guaranteed by Epic 1's deduplicated JSON plus the fresh DB
- [ ] Batches of 500 rows. After each batch the loader yields to the event loop (`await new Promise(r => setTimeout(r, 0))`) so the overlay can repaint
- [ ] `onProgress` reports stage text (e.g., "Loading genes…", "Linking pathogens to genes…") and a monotonically increasing pct reaching 100, weighted by row count
- [ ] Fixture `src/db/__tests__/fixtures/seed.fixture.json` is a valid seed with:
  - 3 pathogens: `path_klebsiella_pneumoniae` and `path_escherichia_coli` with `isPriority: true`, and one non-priority pathogen
  - 4 genes, including `gene_aro3002312` named `KPC-2` with 1 model, one gene with 2 models, and one gene with no HARBORS edges
  - 3 drug classes (including `drug_carbapenem`) and 2 mechanisms (including `mech_antibiotic_efflux`)
  - HARBORS edges covering: KPC-2 ← K. pneumoniae with the real KPC-2 values from Epic 1; a strict-only edge (all `perfect*` null); an edge below 0.25; and an edge from the non-priority pathogen
- [ ] Tests:
  - counts per label and per relationship type exactly match the fixture
  - every node and relationship property read back equals the fixture values: the `models` lists match, null prevalence fields are absent, and no extra properties exist
  - calling `hydrateDatabase` twice leaves the counts unchanged
  - progress reaches 100
- [ ] A Vitest test hydrates the **real** `public/data/amr_seed.json` and asserts that node and relationship counts equal `seed.metadata.counts`. It logs the hydration duration (informational; no timing assertion in CI)

### FE-006: Wire-result to graph transformers
**Description:** As a developer, I want `frontend/src/db/transform.ts` to convert Relate rows into deduplicated `GraphData` keyed by domain IDs so query results merge cleanly into UI state.

**Depends on:** FE-003

**Acceptance Criteria:**
- [ ] `toGraphData(rows)` walks every value in every row (including nested lists/paths):
  - `kind: "node"` values become `GraphNode`, with `id` = `properties.id` and `label` = the first label that is a `NodeLabel`
  - `kind: "relationship"` values become `GraphRel`
- [ ] Relationship endpoints are mapped from internal `start_node`/`end_node` to domain IDs using an internal-ID→domain-ID map built from the nodes in the same result. Relationships whose endpoints are not present are dropped
- [ ] `GraphRel.id` is the deterministic string `${from}|${type}|${to}` (never the internal integer ID)
- [ ] Nodes and relationships are deduplicated by `id`; `mergeGraphData(a, b)` returns a union without duplicates and keeps existing entries
- [ ] Tests use hand-written wire rows that mirror the real envelope format (internal integer IDs differ from domain IDs). They cover endpoint mapping, deduplication, nested values, and merge behavior

### FE-007: Filter-aware Cypher query functions
**Description:** As a developer, I want `frontend/src/db/queries.ts` with typed query functions that apply `QueryFilters` in Cypher and return `GraphData`, so the UI can search, expand, and inspect the full dataset at any filter level.

**Depends on:** FE-005, FE-006

**Acceptance Criteria:**
- [ ] `searchSubgraph(term, filters = DEFAULT_QUERY_FILTERS, limit = 40)` uses the reference search query from "Query Filter Contract" and returns `{ data: GraphData, truncated: boolean, elapsedMs }`. `truncated` is true when the row count equals `limit`
- [ ] `expandNodeNeighborhood(nodeId, label, filters = DEFAULT_QUERY_FILTERS, limit = 50)`:
  - uses a **labeled** match and the reference expansion filter
  - `HARBORS` relationships are filtered; other relationship types are not
  - same return shape as `searchSubgraph`
- [ ] `getSuperbugHubs(filters = DEFAULT_QUERY_FILTERS)` returns the top 5 pathogens, ranked by distinct drug classes reachable through HARBORS edges that pass the filters, plus their filtered pathway subgraph (LIMIT 80). Same return shape
- [ ] `getNodeDetails(nodeId, label, filters = DEFAULT_QUERY_FILTERS)` returns `{ node: GraphNode, neighborCounts: Record<string, number>, harbors: { total: number; matching: number; plasmidBorne: number } }`
  - `neighborCounts` are **unfiltered** totals grouped by relationship type and direction (e.g., `{ CONFERS_RESISTANCE_TO: 4, HARBORS_in: 32, USES_MECHANISM: 1 }`)
  - `harbors.total` = all HARBORS relationships on the node
  - `harbors.matching` = those passing the filters
  - `harbors.plasmidBorne` = those passing the filters that are also plasmid-borne under the active mode
- [ ] `getPrevalenceBreakdown(nodeId, label, filters = DEFAULT_QUERY_FILTERS, limit = 25)`, for a gene or pathogen node:
  - returns `{ rows, totalMatching }`, where each row contains the counterpart's id and name, `isPriority`, and all 12 HARBORS prevalence properties (`null` when absent)
  - covers only HARBORS edges passing the filters
  - sorted by the active-mode prevalence, descending, then counterpart name
- [ ] All queries use parameters (never string interpolation of user input or filter values) and go through `runCypher`
- [ ] Tests against the hydrated fixture:
  - `searchSubgraph("klebs")` and `searchSubgraph("KPC")` return the KPC-2 pathway
  - with `priorityOnly: true`, the non-priority pathogen never appears; with `false`, it does
  - the edge below 0.25 is excluded at `minPrevalence: 0.25` and included at `0`
  - the strict-only edge is excluded in perfect mode even at `minPrevalence: 0`, and included with `includeStrictVariants: true`
  - `expandNodeNeighborhood("gene_aro3002312", "ResistanceGene")` always returns its CONFERS_RESISTANCE_TO neighbors, while its HARBORS neighbors follow the filters
  - `getNodeDetails` and `getPrevalenceBreakdown` return the expected counts and values
  - results contain no duplicate IDs

### FE-008: App shell with hydration loading overlay and filter state
**Description:** As a user, I want the app to show hydration progress on load and then reveal the explorer so I know when it is ready.

**Depends on:** FE-007

**Acceptance Criteria:**
- [ ] `main.tsx` imports Needle base styles once before rendering `App`
- [ ] `App.tsx` has a **static top-level** `import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url"` (never inside a dynamic `import()` or lazy chunk), so the hashed `.wasm` file name is emitted into the main entry JS chunk that FE-013's smoke script inspects
- [ ] `App.tsx` configures the browser initializer (`init(wasmUrl)`), calls `loadSeed()` and `hydrateDatabase()` on mount, and keeps `status: 'loading' | 'ready' | 'error'` state
- [ ] `App.tsx` owns `filters: QueryFilters` state initialized to `DEFAULT_QUERY_FILTERS` and passes it to the canvas, top bar, and drawer
- [ ] `LoadingOverlay.tsx` shows a Needle progress indicator bound to the stage text and percentage
- [ ] On failure, an error state with a Needle button "Retry" re-runs hydration; `onEngineReset` triggers re-hydration with the overlay shown
- [ ] When ready, the layout renders a top-bar region and a canvas region that fill the viewport (flex column; canvas region `flex: 1`, `minHeight: 0`)
- [ ] Root container applies the Needle light theme class (per the installed `@neo4j-ndl/base` docs, e.g., `ndl-theme-light`)

### FE-009: Graph state and NVL canvas rendering
**Description:** As a user, I want query results drawn as a colored graph with a legend so I can see the AMR network.

**Depends on:** FE-008

**Acceptance Criteria:**
- [ ] `useGraphState` hook stores nodes and relationships in `Map`s keyed by domain ID and exposes `replace(data)`, `merge(data)`, `clear()`, and `selectedNodeId`/`setSelectedNodeId`. It has unit tests for replace/merge/clear (Node environment, no DOM required)
- [ ] `GraphCanvas.tsx` renders `InteractiveNvlWrapper` inside a container with explicit non-zero height (it fills the canvas region from FE-008)
- [ ] Nodes map to NVL nodes with `id` = domain ID, `color` from `LABEL_COLORS`, and a caption from `name`. Relationships map with `id`, `from`, `to`, and caption = type
- [ ] `nvlOptions.renderer` is `'webgl'` when the node count exceeds 400, `'canvas'` otherwise
- [ ] `nvlOptions.disableTelemetry` is `true` (NVL reports library usage by default; this option exists in `@neo4j-nvl/base` 2.x `NvlOptions`)
- [ ] `HARBORS` relationships that are plasmid-borne under the active filters (`isPlasmidBorne(rel, filters)`) are visually distinct from other `HARBORS` relationships:
  - e.g., a different color or width, plus a caption suffix such as `HARBORS (plasmid)`
  - use only relationship style properties that exist in the installed NVL `Relationship` type
  - the legend explains the distinction
- [ ] Non-priority pathogens are visually distinguishable from priority pathogens (e.g., a lighter shade of the Pathogen color or a smaller size), and the legend explains it
- [ ] A floating legend lists all four labels with their colors
- [ ] On first ready, the canvas shows `getSuperbugHubs(filters)` results so it is never empty

### FE-010: Canvas interactions and controls
**Description:** As a user, I want to select, expand, and navigate nodes on the canvas so I can explore the graph progressively.

**Depends on:** FE-009

**Acceptance Criteria:**
- [ ] `onNodeClick` sets `selectedNodeId` (the drawer is built in FE-012); `onCanvasClick` clears it
- [ ] `onNodeDoubleClick` calls `expandNodeNeighborhood(node.id, label, filters)` with the current filters and `merge`s the result, keeping existing nodes and their positions
- [ ] When an expansion result has `truncated: true`, a Needle toast or banner (whichever the installed version provides) tells the user more neighbors exist
- [ ] Floating controls: fit (`nvlRef.current?.fit(...)` over the current node IDs), zoom in, zoom out, and clear canvas. Use methods that exist on the installed NVL instance type (check the `.d.ts`)
- [ ] Query errors surface as a user-visible Needle error message, never as an unhandled promise rejection

### FE-011: Top navigation bar with search, presets, filters, theme, and telemetry
**Description:** As a user, I want a top bar to search, run preset views, adjust data filters, switch theme, and see query timing so I can drive the explorer over the full dataset.

**Depends on:** FE-010

**Acceptance Criteria:**
- [ ] `TopNavBar.tsx` contains a Needle `TextInput` that runs `searchSubgraph(term, filters)` on Enter, and on debounced typing (≥ 300 ms, at least 2 characters). Search results **replace** the canvas contents (expansion merges, search replaces)
- [ ] Search, presets, and filter controls are disabled until hydration status is `ready`
- [ ] Preset chips, which all replace the canvas and pass the current filters; the preset terms are constants in one file:
  - "ESKAPE Hubs" → `getSuperbugHubs(filters)`
  - "Carbapenem Resistance" → `searchSubgraph("carbapenem", filters)`
  - "Efflux Pumps" → `expandNodeNeighborhood("mech_antibiotic_efflux", "Mechanism", filters)`
- [ ] Three filter controls next to the search input, each bound to `filters`:
  - "Priority pathogens only" toggle (default on)
  - "Min prevalence" selector with options from `MIN_PREVALENCE_OPTIONS`, labeled `0% (all)`, `0.25%`, `1%`, `5%` (default 0.25%)
  - "Include strict variants" toggle (default off; switches the threshold between `perfectPct` and `strictVariantPct`)
- [ ] The app tracks the **active query** (the last search or preset, with its arguments). Changing any filter re-runs it with the new filters and replaces the canvas; expansions made since are discarded
- [ ] Filter changes that produce an empty result show an inline "No results with current filters" message instead of a blank canvas
- [ ] Light/dark toggle switches the root theme class between Needle light and dark and persists the choice to `localStorage` (key `amr-theme`), restored on load
- [ ] Telemetry badge shows the last query's `elapsed_ms` formatted to 1 decimal place

### FE-012: Inspector drawer with node details and prevalence breakdown
**Description:** As a user, I want a side drawer showing full details of the selected node, including the complete prevalence breakdown, so I can inspect any entity without losing source detail.

**Depends on:** FE-011

**Acceptance Criteria:**
- [ ] `InspectorDrawer.tsx` (Needle drawer component) opens when `selectedNodeId` is set and closes when it is cleared (canvas click or close button)
- [ ] Header shows a Needle badge with the node label (in the label color), the node's display name, and a "Priority pathogen" badge for pathogens with `isPriority`
- [ ] Properties table lists all node properties. For `ResistanceGene`:
  - models are rendered as one row per model (ID, name, type)
  - `aroAccession` links to `https://card.mcmaster.ca/aro/<ARO digits>` (e.g., `ARO:3002312` → `https://card.mcmaster.ca/aro/3002312`; verified working), opened in a new tab with `rel="noopener noreferrer"`
- [ ] Shows unfiltered neighbor counts from `getNodeDetails` as readable sentences (e.g., "Confers resistance to 4 drug classes", "Found in 32 pathogens")
- [ ] Shows "Matching current filters: M of N" using `harbors.matching` and `harbors.total`
- [ ] For `ResistanceGene` nodes with `harbors.plasmidBorne > 0`, shows a Needle badge "Mobile resistance (plasmid-borne)" plus the sentence "Plasmid-borne in P of M matching pathogens". No badge when the count is 0
- [ ] For `ResistanceGene` and `Pathogen` nodes, a **prevalence breakdown table** from `getPrevalenceBreakdown(nodeId, label, filters)` shows, per counterpart:
  - its name, with a priority marker
  - Perfect % and its source
  - Strict variant % and its source
  - the four Chromosome / Plasmid / WGS / Genomic Island percentages for the active mode, with the other mode's four values available on expand or hover
  - Missing values render as "—" (never 0). The first 25 rows are shown, with a "Show all (N)" button that reloads with a higher limit
- [ ] The breakdown and counts refresh when the filters change while the drawer is open
- [ ] "Expand Neighbors" button performs the same merge expansion as double-click

### FE-013: Production build, preview verification, and smoke checklist
**Description:** As a developer, I want an automated check that the production build serves the app, WASM, and seed correctly, plus a documented manual smoke checklist.

**Depends on:** FE-012

**Acceptance Criteria:**
- [ ] `frontend/scripts/smoke-static.mjs <baseUrl>` (Node, no dependencies):
  - accepts base URLs with a path prefix (e.g., `http://localhost:4173/` or `https://owner.github.io/amr-graph-explorer/`)
  - fetches `index.html` and finds the JS entry from the script tags
  - finds the `.wasm` file name by regex in the entry JS, falling back to scanning the other JS chunks referenced from the entry or `index.html`
  - resolves all URLs relative to the base
  - asserts that `index.html` returns 200; the `.wasm` asset returns 200 with `Content-Type` containing `application/wasm`; and `data/amr_seed.json` returns 200, parses as JSON with the expected top-level keys, and its collection lengths equal `metadata.counts`
  - exits non-zero with a clear message on failure. Epic 3 reuses this script against the live site
- [ ] `npm run smoke:preview` builds, starts `vite preview` on a fixed port, runs `smoke-static.mjs` against it, and shuts the server down; it passes
- [ ] `dist/` contains `index.html`, hashed JS/CSS bundles, `data/amr_seed.json`, and the `.wasm` asset
- [ ] `frontend/README.md` contains a manual smoke checklist:
  - app hydrates and the overlay completes, and the hydration time is noted
  - hubs render on load
  - search returns results
  - double-click expands
  - each filter control changes the results as expected: priority off shows non-priority species; 0% plus strict variants shows the most edges
  - drawer opens with details and the prevalence breakdown
  - theme toggle persists after reload
  - telemetry badge shows timing
  - no console errors

## Functional Requirements
- FR-1: All Cypher execution goes through `runCypher` in `relateClient.ts`; no component touches `RelateDb` directly
- FR-2: Hydration completes before any user query is issued; search, presets, and filters are visibly disabled until then
- FR-3: All query results are transformed into `GraphData` keyed by domain IDs (never internal engine IDs) and deduplicated. Search and presets replace the canvas; expansion merges into it
- FR-4: Node colors and legend match `LABEL_COLORS`
- FR-5: Search, expansion, and hub queries are capped (LIMIT 40/50/80), with user-visible feedback when an expansion is truncated
- FR-6: The app works fully offline after initial load (all assets static, no runtime API calls)
- FR-7: All asset and data URLs are relative to `import.meta.env.BASE_URL` so the app runs under a sub-path
- FR-8: Cypher writes use explicit property keys/assignments only; no map-merge `+=` or map replacement `=`
- FR-9: No third-party telemetry: NVL runs with `disableTelemetry: true`
- FR-10: **All data stays in Relate; all filtering happens in Cypher.** Graph-returning queries accept `QueryFilters`, pass them as parameters, and follow the "Query Filter Contract" semantics exactly. No client-side pre-filtering of the seed before hydration
- FR-11: Missing prevalence values are shown as missing ("—"), never as 0, and are never coalesced to 0 in filters

## Non-Goals
- Backend server, authentication, or persistence beyond the `localStorage` theme
- Persisting filter settings across reloads or in the URL
- Editing or mutating graph data from the UI (read-only explorer)
- COOP/COEP headers or Web Worker/OPFS storage (not needed for the in-memory engine)
- System-theme auto-detection or custom color schemes
- Static deployment and CI automation — Epic 3
- Browser E2E automation (Playwright etc.); the manual smoke checklist is the UI verification method
- Mobile/touch-optimized layout (desktop-first)
- ETL changes — Epic 1 owns `amr_seed.json`

## Technical Considerations
- `db.execute` is synchronous, so a single long query blocks the main thread. Keep batches at 500 rows and yield between batches during hydration. Total main-thread time is ≈2.6 s on the full seed, broken into ~70 short tasks
- Always match the start node with its label (`MATCH (n:ResistanceGene {id: $id})`) so the `id` index is used. Unlabeled lookups scan every node
- With `priorityOnly = false` and a search term that matches nothing, a search scans the full pathway product (≈190 ms measured). This is acceptable, but do not remove the `LIMIT`
- NVL renders blank if its parent has zero height; enforce sizing through the flex layout in FE-008/FE-009
- Needle and NVL APIs change between major versions. Read the installed `.d.ts` files and pick the matching component/prop names rather than relying on memory
- Licensing: Needle (`@neo4j-ndl/*`) is GPL-3.0 and NVL has a custom Neo4j license. Epic 3 documents this in the README; do not vendor or modify these packages

## Success Metrics
- All four quality gates pass on every story
- The Vitest suite (WASM smoke, client queue/errors/reset, hydration fidelity on fixture and real seed, transformers, filter-aware queries) passes in Node
- `npm run smoke:preview` passes
- Manual flow works in production preview: hydrate → hubs → search → change filters → click → expand → inspect breakdown → toggle theme
- Full hydration completes in under 4 s on a standard laptop; search and expansion queries return in under 300 ms on the full seed in every filter combination

## Open Questions
- Exact Needle v5 component names for the toast, drawer, toggle, select, and progress indicator — resolve by reading the installed package types in each story
