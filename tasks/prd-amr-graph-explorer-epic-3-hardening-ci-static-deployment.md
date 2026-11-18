# PRD: AMR Graph Explorer — Epic 3: Hardening, CI & Static Deployment

## Overview
Harden the completed AMR Graph Explorer (Epic 1: ETL pipeline, Epic 2: frontend) for production. This epic adds GitHub Actions CI quality gates, automated deployment to **GitHub Pages** via GitHub Actions with a post-deploy smoke check, mechanical size budgets, production verification docs, and a complete contributor runbook. The final product is a zero-backend static site.

This is Epic 3 of 3. **Prerequisites:** Epics 1 and 2 are complete. `etl/build_amr_seed.py` produces `frontend/public/data/amr_seed.json`, all frontend gates pass, `frontend/vite.config.ts` uses `base: './'`, and `frontend/scripts/smoke-static.mjs` plus `npm run smoke:preview` exist (FE-013).

**Agent vs. human split:** ralph's agent writes and locally verifies all configuration, workflows, scripts, and docs. Steps that require a GitHub account, repository settings, a live deployment, or a real browser are listed under "Manual Steps (Human)" and are **not** user stories. Agent stories must not block on them.

## Goals
- Enforce all quality gates in CI on every push and pull request
- Deploy `frontend/dist` to GitHub Pages automatically on push to `main`, then smoke-check the live site from the workflow
- Enforce payload and bundle size budgets mechanically in CI
- Document production verification and the full ETL → deploy runbook, including licensing obligations

## Quality Gates

These commands must pass for every user story (ETL commands from the repository root; npm commands from `frontend/`):
- `python -m py_compile etl/*.py` — ETL syntax check
- `pytest etl/ -q` — ETL tests
- `npm run typecheck` — TypeScript checking
- `npm run lint` — ESLint
- `npm run test` — Vitest
- `npm run build` — Vite production build
- `npm run smoke:preview` — production preview serves the app, `.wasm` (`application/wasm`), and seed JSON

For stories that add or change files under `.github/workflows/`, also:
- Workflows pass `actionlint` if it is installed (or can be run via `go run github.com/rhysd/actionlint/cmd/actionlint@latest`); otherwise each file parses with `npx --yes js-yaml <file>`. Record which validator was used in `.ralph-tui/progress.md`

## Hosting Decision (made during PRD review)
- **Host: GitHub Pages, deployed with GitHub Actions** (`actions/configure-pages`, `actions/upload-pages-artifact`, `actions/deploy-pages`). No third-party account is needed.
- **COOP/COEP headers are not required:** the Relate engine is single-threaded and does not use `SharedArrayBuffer` (verified in Epic 2). GitHub Pages' inability to set custom headers is therefore not a blocker. Do not add header workarounds such as `coi-serviceworker`.
- GitHub Pages serves `.wasm` as `application/wasm`; the post-deploy smoke check verifies this on every deploy.
- Pages serves the site under `/<repo-name>/`. The app already uses relative asset URLs (`base: './'`, `import.meta.env.BASE_URL`), so no per-repo configuration is needed.
- No custom cache headers are possible on Pages; Vite's hashed filenames provide cache busting. Header and caching tuning are out of scope.
- GitHub Pages has no native per-PR preview deployments. PRs instead get CI gates plus a downloadable `dist` artifact (see OPS-002).

## User Stories

### OPS-001: GitHub Actions CI workflow
**Description:** As a maintainer, I want a CI workflow that runs all quality gates on every push and pull request so regressions are caught before merge.

**Acceptance Criteria:**
- [ ] `.github/workflows/ci.yml` triggers on `push` to `main`, all `pull_request` events, and `workflow_dispatch`
- [ ] Job `etl`: `actions/setup-python` with Python 3.12 and `cache: pip` keyed on `etl/requirements-dev.txt`; runs `pip install -r etl/requirements-dev.txt`, `python -m py_compile etl/*.py`, and `pytest etl/ -q`
- [ ] Job `frontend` (working directory `frontend`): `actions/setup-node` with Node 22 and `cache: npm` keyed on `frontend/package-lock.json`; runs `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`, and `npm run smoke:preview`
- [ ] Neither job needs network access to CARD or `etl/raw_data/`; CI uses the committed `amr_seed.json`
- [ ] The workflow sets least-privilege `permissions: contents: read` at the top level and pins actions to a major version (e.g., `actions/checkout@v4`)
- [ ] Every command the workflow runs has been executed locally and passes; the workflow file passes the workflow validator gate

### OPS-002: GitHub Pages deployment with post-deploy smoke check
**Description:** As a maintainer, I want `frontend/dist` deployed to GitHub Pages automatically after CI passes on `main` and verified live, so the latest app is always online with no manual build or upload.

**Depends on:** OPS-001

**Acceptance Criteria:**
- [ ] On pushes to `main` only, the `frontend` job uploads `frontend/dist` with `actions/upload-pages-artifact` (after all gates pass)
- [ ] A `deploy` job (`needs: [etl, frontend]`, `if: github.event_name == 'push' && github.ref == 'refs/heads/main'`) uses `actions/deploy-pages` in a step that explicitly declares `id: deployment` (required for `steps.deployment.outputs.page_url` to resolve), with job-level permissions `pages: write` and `id-token: write`, environment `github-pages` (URL from the deploy step output), and `concurrency: { group: pages, cancel-in-progress: false }`
- [ ] After deployment, the `deploy` job checks out the repo and runs `node frontend/scripts/smoke-static.mjs "${{ steps.deployment.outputs.page_url }}"` with a short retry loop (e.g., up to 5 attempts, 10 s apart) to tolerate propagation delay; the job fails if the smoke check fails
- [ ] On pull requests, the `frontend` job uploads `frontend/dist` as a regular build artifact (`actions/upload-artifact`, 7-day retention) for manual preview
- [ ] `dist/` and `node_modules/` remain gitignored; the deployment never commits build output
- [ ] Root `README.md` "Deployment" section documents: the one-time repo setting (Settings → Pages → Source: GitHub Actions), the deploy flow, the post-deploy smoke check, how to preview a PR (download the artifact, then run `npx vite preview --outDir <dir>` or any static server), and a live URL placeholder `https://<owner>.github.io/<repo>/`. Fill in the real URL if `git remote get-url origin` is configured; otherwise leave the placeholder for the human step
- [ ] The workflow file passes the workflow validator gate

### OPS-003: Payload and bundle size budgets in CI
**Description:** As a maintainer, I want mechanical size budgets so the seed payload, JavaScript bundle, and WASM asset stay small without relying on convention.

**Depends on:** OPS-001

**Acceptance Criteria:**
- [ ] `frontend/scripts/check-budgets.mjs` (Node, no dependencies) has tunable constants at the top:
  - All budgets use binary units: 1 KiB = 1,024 bytes and 1 MiB = 1,048,576 bytes. Write them as products (e.g., `10 * 1024 * 1024`) so the unit is unambiguous
  - Seed (raw): `SEED_MAX_BYTES = 10 MiB` (fail; identical to the ETL's `MAX_OUTPUT_BYTES`) and `SEED_WARN_BYTES = 9 MiB` (warn). The committed lossless v4.0.2 seed measures 8,032,745 bytes (~7.7 MiB) raw, so a lower warning threshold would leave too little headroom and fire on modest CARD growth
  - Seed (gzipped): `SEED_GZIP_MAX_BYTES = 1 MiB` (fail; measured 418,949 bytes). This is what users actually download, since GitHub Pages serves JSON gzip-compressed
  - `WASM_MAX_BYTES = 9 MiB` (fail; the measured asset is ~7.1 MB)
  - `JS_GZIP_MAX_BYTES` (fail)
- [ ] Record the measured seed sizes (raw and gzipped) in comments beside the seed constants
- [ ] `JS_GZIP_MAX_BYTES` is set from the actual build: measure the gzipped total of `dist/assets/*.js` (using `zlib.gzipSync`) and set the budget to that value plus ~25%, rounded up to the nearest 100 KB. Record the measurement in a comment beside the constant
- [ ] The script prints a table of each measured asset (raw and gzipped size versus budget) and exits non-zero if any fail budget is exceeded
- [ ] `npm run budgets` runs it against `dist/`; the CI `frontend` job runs it after `npm run build`
- [ ] Root `README.md` documents the budgets, the warn/fail policy, and how to tune them
- [ ] The workflow file passes the workflow validator gate

### OPS-004: Production verification instrumentation and checklist
**Description:** As a developer, I want hydration timing exposed in the app and a production smoke checklist documented so a human can verify the live deployment quickly and record performance.

**Depends on:** OPS-002

**Acceptance Criteria:**
- [ ] The app places marks `amr:seed-fetch-start`, `amr:seed-fetch-end`, `amr:hydration-start`, `amr:hydration-end` and creates measures `performance.measure('amr:seed-fetch', 'amr:seed-fetch-start', 'amr:seed-fetch-end')`, `performance.measure('amr:hydration', 'amr:hydration-start', 'amr:hydration-end')`, and `performance.measure('amr:time-to-interactive', undefined, 'amr:hydration-end')` (omitting the start mark measures from `performance.timeOrigin`). Do not use the legacy `'navigationStart'` string or other `PerformanceTiming` names. Measures are created once per successful hydration (re-hydration after a retry/engine reset clears and re-creates them)
- [ ] The app logs one summary line to the console (e.g., `[amr] seed fetch 85 ms, hydration 640 ms, interactive 910 ms`)
- [ ] A Vitest test covers the timing helper (pure function that formats the measures), independent of the DOM
- [ ] `frontend/README.md` gains a "Production smoke checklist" covering:
  - live URL loads and the hydration overlay completes
  - hubs render
  - search returns results
  - each filter control changes results: turning "Priority pathogens only" off shows non-priority species; min prevalence 0% plus "Include strict variants" shows the most edges
  - double-click expands
  - drawer opens with an ARO link and the prevalence breakdown table, with missing values shown as "—"
  - KPC-2's drawer shows the "Mobile resistance (plasmid-borne)" badge
  - plasmid HARBORS edges are styled distinctly
  - theme toggle persists after reload
  - telemetry badge shows `elapsed_ms`
  - no console errors
- [ ] It also documents devtools checks: the Network tab shows the `.wasm` request with status 200 and `Content-Type: application/wasm`, and `data/amr_seed.json` returns 200; the console shows the `[amr]` timing line. Do **not** include a `crossOriginIsolated` check (not required)
- [ ] Root `README.md` has a "Performance" section with a results table (load, hydration, time-to-interactive) and the targets: full-dataset hydration under 4 s and time-to-interactive under 5 s on a standard laptop; queries under 300 ms in every filter combination. Node measured ≈2.6 s for hydration, and browsers are typically somewhat slower. Values are left as `TBD` for the human to fill in after the first deploy

### OPS-005: Project README, runbook, and licensing notes
**Description:** As a new contributor, I want a single README explaining the complete ETL → seed → frontend → CI → deploy pipeline so I can run, verify, and deploy the project from scratch.

**Depends on:** OPS-002, OPS-003, OPS-004

**Acceptance Criteria:**
- [ ] Root `README.md` includes a text architecture diagram: CARD archives → `etl/fetch_card.py` → `etl/raw_data/` → `etl/build_amr_seed.py` → `frontend/public/data/amr_seed.json` → Vite build → GitHub Actions CI → GitHub Pages
- [ ] Sections: prerequisites (Python ≥ 3.11, Node ≥ 22); CARD data acquisition (automated `fetch_card.py`, manual fallback with exact URLs, note that the prevalence archive is ~1.8 GB and is streamed); ETL run; frontend dev; all quality gate commands; CI; deployment; links to the production smoke checklist and Performance section
- [ ] "Data model" section:
  - the data-fidelity principle: the seed is a lossless copy of the CARD source, minus sequence fields
  - "keep all data in Relate, filter in Cypher": the three `QueryFilters` controls, their defaults, and their exact semantics (`perfect` vs. `strictVariant`; missing values are excluded, never treated as 0)
  - a link to Epic 1's "Output Schema"
- [ ] "Updating CARD data" section: fetch a new version, rebuild, run `etl/verify_seed_fidelity.py`, review the printed counts and the KPC-2 spot-check, run the gates, and commit the new `amr_seed.json`. ETL re-runs are manual and never triggered automatically
- [ ] "Working with ralph-tui" section: the `tasks/prd-*.md` sources and their `tasks/prd-epic-{1,2,3}.json` conversions, run order (`ralph-tui run --prd tasks/prd-epic-1.json`, then epic 2, then epic 3), and that `.ralph-tui/progress.md` carries context between epics
- [ ] "Licensing & attribution" section: CARD data terms (free for academic/non-commercial use; commercial use requires McMaster University permission) with a CARD citation link; `@neo4j-ndl/*` (Needle) is GPL-3.0; `@neo4j-nvl/*` uses a custom Neo4j license; the project license must be chosen by the maintainer (see Manual Steps). Raw CARD archives and TSVs are never committed or deployed; only the derived `amr_seed.json` ships
- [ ] Every local command in the README has been executed successfully in this story; commands needing a GitHub remote or browser are clearly marked as manual. No stale instructions remain (e.g., no references to COOP/COEP requirements, Netlify, or Vercel)

## Manual Steps (Human)
These are outside ralph's scope. Do them after OPS-002 is complete (or at the end of the epic).
1. Create the GitHub repository, add it as `origin`, and push `main`.
2. In repo Settings → Pages, set Source to "GitHub Actions".
3. Confirm the first `ci.yml` run on `main` is green, including the `deploy` job's post-deploy smoke check. Record the live URL in `README.md`.
4. Run the production smoke checklist from `frontend/README.md` against the live URL in a real browser, and fill in the Performance table in `README.md`.
5. Choose a project license compatible with the dependency licenses (Needle is GPL-3.0) and the CARD data terms; add `LICENSE`.

## Functional Requirements
- FR-1: CI runs both the ETL (Python) and frontend (Node) gates on every push and PR; a failure in either fails the workflow and blocks deployment
- FR-2: Deployment to GitHub Pages is fully automated on push to `main` after the gates pass; no manual build or upload steps
- FR-3: Every deployment is followed by an automated live smoke check (`index.html`, `.wasm` with `application/wasm`, seed JSON)
- FR-4: Size budgets are enforced mechanically in CI
- FR-5: Raw CARD archives and TSVs are never committed or deployed; only the derived `amr_seed.json` ships

## Non-Goals
- Backend server, authentication, or persistence (the app remains fully static)
- COOP/COEP headers, service-worker header shims, and custom cache headers
- Browser E2E automation (Playwright etc.); the manual smoke checklist is the UI verification method
- Per-PR preview deployments (not supported by GitHub Pages; artifacts are provided instead)
- Multi-host support (Netlify/Vercel), custom domains, and CDN tuning
- Mobile/touch layout, i18n, and analytics collection
- Automatically re-running the ETL when CARD versions change

## Technical Considerations
- `actions/deploy-pages` requires `pages: write` and `id-token: write` on the deploy job only; keep the rest of the workflow at `contents: read`
- The ralph agent cannot push to GitHub or observe workflow runs. Verify workflows by running each step's commands locally and validating the YAML; the live behavior is confirmed in the Manual Steps
- `smoke-static.mjs` (from FE-013) must accept a base URL with a path prefix (e.g., `https://owner.github.io/amr-graph-explorer/`) and resolve asset URLs relative to it

## Success Metrics
- CI runs green in under 5 minutes on a clean checkout
- Every push to `main` deploys automatically and passes the post-deploy smoke check
- The live app passes the manual production smoke checklist, with full-dataset hydration under 4 s and time-to-interactive under 5 s on a standard laptop
- Size budgets are enforced, with measured values documented

## Open Questions
- None blocking. Project license choice is a human decision (Manual Step 5).
