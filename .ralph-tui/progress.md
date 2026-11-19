# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- GitHub Actions `defaults.run.working-directory` applies only to `run` steps, not action inputs; keep `frontend/dist` repository-root-relative in upload actions. When a job adds Pages permissions, retain `contents: read` explicitly so the post-deploy checkout remains authorized.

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
