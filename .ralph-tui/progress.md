# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- GitHub Actions `defaults.run.working-directory` applies only to `run` steps, not action inputs; keep `frontend/dist` repository-root-relative in upload actions. When a job adds Pages permissions, retain `contents: read` explicitly so the post-deploy checkout remains authorized.
- Size budgets gzip each JavaScript asset separately with `zlib.gzipSync` and sum the results, matching what users download. Derive the JavaScript limit from that total plus 25% headroom, rounded up to the nearest 100 KiB.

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
