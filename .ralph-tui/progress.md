# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- Run `npm run typecheck` and `npm run build` sequentially in `frontend/`; both use the same TypeScript project build-info files. Lint and tests can run independently.
- For Relate tests, call `resetRelateForTests()` and then `configureRelateInit(initRelateNode)` before each test. `resetDatabase()` creates a fresh in-memory DB without re-initializing the WASM module.
- Narrow a nullable envelope field to a successful result with `Omit<RelateEnvelope<Row>, 'error'> & { error: null }`; directly intersecting `error: string | null` with `error: null` collapses the result type to `never`.
- Relate accepts named indexes with `CREATE INDEX name FOR (n:Label) ON (n.id)` before ingestion; returning nodes and relationships through `runCypher` lets tests assert complete property maps, including absent null-valued properties.
- Transform Relate rows in two passes: recursively collect all wire entities, build the internal-ID-to-domain-ID node map, then resolve relationship endpoints. This handles nested/path values and relationships that appear before their nodes.
- Cypher labels cannot be parameterized. Keep labeled `MATCH` prefixes in a `Record<NodeLabel, string>` so query variants use only static, domain-approved labels while all user input and filter values remain parameters.

---

## [2026-11-18] - FE-001
- Scaffolded `frontend/` with the current Vite React 19 TypeScript setup, required Relate/NVL/Needle dependencies, Vitest, and ESLint.
- Added all six package scripts, current project-reference TypeScript configs, a minimal React app, and frontend install/dev/test/build documentation in the root `README.md`.
- Files changed: `README.md`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.ts`, `frontend/tsconfig*.json`, `frontend/eslint.config.js`, `frontend/index.html`, `frontend/.gitignore`, and `frontend/src/*`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` all pass.
- **Learnings:**
  - create-vite 9.3.4 currently scaffolds TypeScript 7 and Oxlint. This story requires ESLint, whose current typescript-eslint peer range excludes TypeScript 7, so TypeScript is pinned to 5.9.3 without bypassing peer checks.
  - With TypeScript 5.9, `moduleResolution: "nodenext"` also requires `module: "nodenext"` in `tsconfig.node.json`.
  - The production build preserves `public/data/amr_seed.json` under `dist/data/`.
---

## [2026-11-19] - FE-002
- Configured Vite with a relative base and Relate exclusion from dependency optimization, configured Vitest's Node environment, added a Node WASM initializer and real-engine smoke test, and referenced the WASM URL from the app so production emits the asset.
- Files changed: `frontend/vite.config.ts`, `frontend/tsconfig.app.json`, `frontend/src/App.tsx`, `frontend/src/test/initRelateNode.ts`, and `frontend/src/db/__tests__/wasm.smoke.test.ts`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` all pass. The build lists `dist/index.html`, `dist/data/`, `dist/assets/index-B-211s29.js`, `dist/assets/index-yP8UipI2.css`, and `dist/assets/relate_bg-OqjMHsfI.wasm`.
- **Learnings:**
  - `createRequire(import.meta.url).resolve('@relate/relate-wasm/relate_bg.wasm')` resolves the exported WASM file without a hard-coded `node_modules` path.
  - Because the app TypeScript config restricts `types`, Node-only test helpers require `node` alongside `vite/client` in `tsconfig.app.json`.
  - A referenced static `relate_bg.wasm?url` import in `App.tsx` makes Vite emit the hashed WASM asset into `dist/assets/`.
---

## [2026-11-19] - FE-003
- Added the complete seed, metadata, query-filter, label/color, Relate wire/envelope, and app graph TypeScript contracts.
- Implemented pure active-prevalence, plasmid-borne, and filter predicate helpers with unit tests covering mode selection, missing values, priority filtering, and threshold boundaries.
- Files changed: `frontend/src/types/amr.ts`, `frontend/src/db/filters.ts`, `frontend/src/db/__tests__/filters.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (2 files, 8 tests), and `npm run build` all pass.
- **Learnings:**
  - `Omit<HarborsEdge, 'from' | 'to'>` gives the filter helpers a reusable prevalence-only input type without duplicating the 12-property schema.
  - Keeping Relate and graph properties as `Record<string, unknown>` preserves arbitrary engine values without using `any`; consumers must narrow values before use.
---

## [2026-11-19] - FE-004
- Implemented the injectable lazy Relate client singleton, serialized query queue, parameterized envelope handling, fresh-database reset, and WASM trap recovery with engine-reset subscriptions.
- Added real-WASM tests for successful and invalid queries, ordered concurrent execution, recovery after query errors, database reset without module re-initialization, and trap recovery with listener notification.
- Corrected `RelateQueryResult` to omit the nullable envelope error before narrowing it to `null`.
- Files changed: `frontend/src/db/relateClient.ts`, `frontend/src/db/__tests__/relateClient.test.ts`, `frontend/src/types/amr.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (3 files, 14 tests), and `npm run build` all pass.
- **Learnings:**
  - `db.execute` reports Cypher failures in the envelope while thrown `WebAssembly.RuntimeError` values must be classified with `isWasmTrap`; these failure paths need separate handling.
  - Chaining every operation off a rejection-swallowing queue tail preserves submission order and keeps later queries usable after failures.
  - `resetDatabase()` can reuse the initialized module by replacing the cached database with `new RelateDb()`; trap recovery instead clears the cache so the injected initializer runs on the next query.
---

## [2026-11-19] - FE-005
- Implemented seed fetching with explicit HTTP/JSON failure errors and fresh-database hydration using four `id` indexes, explicit-property `UNWIND`/`CREATE` statements, 500-row batches, event-loop yields, and row-weighted progress through 100.
- Added a lossless synthetic fixture covering the KPC-2 real prevalence values, strict-only and low-prevalence edges, a non-priority pathogen, multiple gene models, a null model type, and a gene without HARBORS edges.
- Added fixture tests for exact counts, every node/relationship property, null-value omission, model-list conversion, idempotent rehydration, and monotonic progress; added full public-seed tests comparing all database counts with `seed.metadata.counts` and logging hydration duration.
- Files changed: `frontend/src/db/seedLoader.ts`, `frontend/src/db/__tests__/fixtures/seed.fixture.json`, `frontend/src/db/__tests__/seedLoader.test.ts`, `frontend/src/db/__tests__/seedLoader.realSeed.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (5 files, 23 tests), and `npm run build` all pass.
- **Learnings:**
  - The named Neo4j-style index syntax `CREATE INDEX name FOR (n:Label) ON (n.id)` is accepted by Relate 1.1.0 and can be created immediately after a fresh database reset.
  - Null-valued keys in parameterized `CREATE` maps are absent from returned relationship properties, while parallel model-list properties retain empty strings in place of null model types as intended.
---

## [2026-11-19] - FE-006
- Implemented recursive Relate wire-row transformation into deduplicated domain-keyed `GraphData`, including nested list/path traversal, two-pass endpoint resolution, dangling-relationship removal, deterministic relationship IDs, and non-mutating graph merges that preserve existing entries.
- Added hand-written wire-result tests covering internal-to-domain endpoint mapping, independent row ordering, nested values, node and relationship deduplication, missing endpoints, and merge behavior.
- Files changed: `frontend/src/db/transform.ts`, `frontend/src/db/__tests__/transform.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (6 files, 28 tests), and `npm run build` all pass.
- **Learnings:**
  - Collecting wire nodes and relationships separately before constructing graph data makes endpoint mapping independent of row and property order.
  - A visited-object set allows recursive traversal to handle repeated references and cycles without changing first-seen deduplication semantics.
---

## [2026-11-19] - FE-007
- Implemented parameterized, filter-aware search, labeled neighborhood expansion, two-stage superbug-hub ranking and pathway queries, node details with directional neighbor and HARBORS counts, and sorted prevalence breakdowns with independent matching totals.
- Added real-WASM fixture tests covering case-insensitive search, priority and prevalence filters, strict-only and low-prevalence edges, truncation, expansion behavior, hub filtering, unfiltered totals, plasmid counts, complete prevalence values, sorting, limits, and duplicate-free graph results.
- Files changed: `frontend/src/db/queries.ts`, `frontend/src/db/__tests__/queries.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (7 files, 43 tests), and `npm run build` all pass.
- **Learnings:**
  - Relate supports `count(DISTINCT ...)`, grouped directional neighbor counts, list membership parameters, and ordering by the active-prevalence `CASE` expression used by these queries.
  - Ranking hub pathogen IDs before running a second filtered pathway query keeps the top-five ranking separate from the graph's 80-row cap; their elapsed timings are summed for telemetry.
  - Separate incoming and outgoing `GROUP BY type(r)` queries make unfiltered directional neighbor totals explicit and avoid relying on engine-specific relationship endpoint functions.
---

