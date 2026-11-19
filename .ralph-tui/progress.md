# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- GitHub Actions `defaults.run.working-directory` applies only to `run` steps, not action inputs; keep `frontend/dist` repository-root-relative in upload actions. When a job adds Pages permissions, retain `contents: read` explicitly so the post-deploy checkout remains authorized.
- Size budgets gzip each JavaScript asset separately with `zlib.gzipSync` and sum the results, matching what users download. Derive the JavaScript limit from that total plus 25% headroom, rounded up to the nearest 100 KiB.
- When the committed seed must remain untouched, verify the real-data ETL with `python3 etl/build_amr_seed.py --out /tmp/opencode/<file>` followed by `cmp` against the committed seed. For forced-fetch verification, add an isolated `--raw-dir /tmp/opencode/<dir>` so raw inputs are also untouched.

---

## [2026-11-19] - OPS-002
- Extended `.github/workflows/ci.yml` with main-only Pages configuration and artifact upload, a gated `deploy` job with the required permissions, environment and concurrency, and a post-deploy live smoke check with five attempts ten seconds apart.
- Added seven-day `frontend-dist` artifacts on pull requests and documented the Pages setting, deployment flow, live smoke check, PR preview, and live URL placeholder in the root README. No remote is configured, so the placeholder remains.
- Files changed: `.github/workflows/ci.yml`, `README.md`, and `.ralph-tui/progress.md`.
- Verified `python -m py_compile etl/*.py`, `pytest etl/ -q` (69 passed), `npm run typecheck`, `npm run lint`, `npm run test` (10 files, 64 passed), `npm run build`, and `npm run smoke:preview`. The smoke check passed for the entry JavaScript, WASM with `application/wasm`, and seed JSON.
- Workflow validator: `go run github.com/rhysd/actionlint/cmd/actionlint@latest .github/workflows/ci.yml` passed.
- **Learnings:**
  - Job-level permissions replace the workflow-level permission set, so `contents: read` must accompany `pages: write` and `id-token: write` for the post-deploy checkout.
  - Pass `steps.deployment.outputs.page_url` through a step environment variable to keep the retry shell simple and let the existing path-prefix-aware smoke checker handle the Pages URL.
---

## [2026-11-19] - OPS-003
- Added dependency-free `frontend/scripts/check-budgets.mjs` with binary-unit raw/gzip budgets, measured-size comments, a measurement table, seed warning handling, and non-zero exits for exceeded fail budgets or missing build assets.
- Added `npm run budgets`, inserted it into the frontend CI job after the build, and documented the current budgets, warn/fail policy, binary units, and tuning procedure in the root README.
- Files changed: `frontend/scripts/check-budgets.mjs`, `frontend/package.json`, `.github/workflows/ci.yml`, `README.md`, and `.ralph-tui/progress.md`.
- Measured the current build at 8,032,745 bytes raw and 456,240 bytes gzipped for the seed, 1,632,131 bytes raw and 440,279 bytes gzipped for all JavaScript, and 7,131,140 bytes raw for WASM. The JavaScript budget is 600 KiB: 25% headroom over 440,279 bytes, rounded up to the nearest 100 KiB.
- Verified `python3 -m py_compile etl/*.py` (the environment has no `python` alias), `pytest etl/ -q` (69 passed), `npm run typecheck`, `npm run lint`, `npm run test` (10 files, 64 passed), `npm run build`, `npm run budgets`, and `npm run smoke:preview`. The smoke check passed for the entry JavaScript, WASM with `application/wasm`, and seed JSON; the committed seed has no diff.
- Workflow validator: `go run github.com/rhysd/actionlint/cmd/actionlint@latest .github/workflows/ci.yml` passed.
- **Learnings:**
  - Gzip each JavaScript asset independently before summing; compressing their concatenation would not represent the transferred assets.
  - Local default zlib gzip output for the seed is 456,240 bytes, differing from the PRD's 418,949-byte reference measurement, so the constant records both values while the table reports the actual local measurement.
---

## [2026-11-19] - OPS-004
- Added `frontend/src/hydrationTiming.ts` with the exact User Timing marks and measures (`amr:seed-fetch`, `amr:hydration`, `amr:time-to-interactive`), a pure `formatHydrationSummary` helper, and one `[amr] seed fetch … ms, hydration … ms, interactive … ms` console line. `App.tsx` marks the seed fetch around `loadSeed`, marks hydration around `hydrateDatabase`, and completes timing only for the active successful hydration.
- Added `frontend/src/__tests__/hydrationTiming.test.ts` covering the pure formatter independently of the DOM.
- Reworked the frontend README's manual checklist into a production smoke checklist with all required UI checks, the KPC-2 mobile-resistance badge, distinct plasmid `HARBORS` styling, and the Network/Console developer-tools checks. Added a root README Performance section with a TBD results table, hydration/time-to-interactive/query targets, and the Node ≈2.6 s hydration note.
- Files changed: `frontend/src/hydrationTiming.ts`, `frontend/src/__tests__/hydrationTiming.test.ts`, `frontend/src/App.tsx`, `frontend/README.md`, `README.md`, and `.ralph-tui/progress.md`.
- Verified `python3 -m py_compile etl/*.py` (the environment has no `python` alias), `pytest etl/ -q` (69 passed), `npm run typecheck`, `npm run lint`, `npm run test` (11 files, 66 passed), `npm run build`, and `npm run smoke:preview`. Also ran `npm run budgets` (seed 8,032,745 raw/456,240 gzip; JavaScript 440,578 gzip; WASM 7,131,140 raw; all pass). The committed seed has no diff.
- **Learnings:**
  - Keep the seed-fetch marks tied to the cached seed promise so engine resets rehydrate without re-fetching while the three measures are cleared and recreated; retries after a fetch failure clear the stale seed marks.
  - Passing `undefined` as a measure's start uses `performance.timeOrigin` and works in both browsers and Node without legacy `PerformanceTiming` names.
  - Create measures only after confirming the hydration operation is still active, otherwise a superseded engine-reset operation could log a false success timing.
---

## [2026-11-19] - OPS-006
- Expanded the root `README.md` into the complete contributor runbook: pipeline architecture, prerequisites, real/fixture data quick-starts, automated and manual CARD acquisition, ETL and frontend commands, all quality gates, CI, deployment, data fidelity and exact `QueryFilters` semantics, CARD update workflows for both repository phases, budgets, performance, ralph-tui orchestration, and licensing/attribution.
- Linked Epic 1's Output Schema, the ETL reference, production smoke checklist, and `docs/going-public.md`; retained the live URL placeholder because no `origin` remote exists and clearly marked browser/remote/artifact steps as manual. Confirmed CARD's primary citation and usage terms from its About page.
- Files changed: `README.md` and `.ralph-tui/progress.md`.
- Verified dependency setup, `npm ci`, `npm run seed:ensure` (real CARD 4.0.2 seed), both fetch commands, the forced fetch into an isolated temporary raw-data directory, `npm run dev` via an HTTP response check, `python -m py_compile etl/*.py` (through a shell-local `python` → `python3` function because no alias is installed), `pytest etl/ -q` (69 passed), `npm run typecheck`, `npm run lint`, `npm run test` (11 files, 66 passed), `npm run build`, `npm run budgets`, and `npm run smoke:preview`.
- Built the real seed to `/tmp/opencode/amr_seed.ops006.json`, confirmed it is byte-identical with `cmp`, and passed `python3 etl/verify_seed_fidelity.py --seed /tmp/opencode/amr_seed.ops006.json --check-kpc2` (all counts, 80,108 cells, and KPC-2). `git diff --check` and `git diff --exit-code -- frontend/public/data/amr_seed.json` pass; the committed seed remains unchanged.
- **Learnings:**
  - The deterministic builder makes documentation-command verification safe even under the no-seed-rewrite rule: use a temporary `--out` and compare bytes instead of invoking the default output path in the repository.
  - The CARD About page is both the usage-terms source and the canonical citation source; its primary citation is Alcock et al. 2023, PMID 36263822.
---
