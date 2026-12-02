# PRD: Epic A — Data Scrub, Repo Hygiene & Reproducible Setup

## Overview

Transition `amr-graph-explorer` from its temporary "private phase" (where `frontend/public/data/amr_seed.json` was tracked in Git and working-tree database artifacts accumulated) to a permanently clean, public-ready repository containing **zero raw or derived CARD data**.

All automated tests, builds, budgets, and smoke checks must succeed on a clean clone with zero network access by automatically falling back to the synthetic fixture (`frontend/src/db/__tests__/fixtures/seed.fixture.json`), while `README.md` provides a clear, reproducible 3-command local workflow to fetch and build the full CARD dataset for both the standalone Web Explorer and the MCP Server.

> **Important orchestration boundary:** Automated agent stories must **never** run `git filter-repo` or rewrite Git commit history mid-run, as rewriting `HEAD` breaks `ralph-tui` session tracking. Agents untrack files, update `.gitignore`, fix scripts/tests, and update documentation; history purging is executed once by the maintainer in the Manual Steps section at the end of this epic.

## Goals

- Untrack `frontend/public/data/amr_seed.json` and ignore all raw/derived CARD artifacts (`amr_seed.json`, `*.rl`, `etl/raw_data/`, `etl/output/`, `*.pyc`).
- Remove root-level clutter (`test_amr.rl` if present, and move root `prd-mcp.json` into `tasks/`).
- Guarantee `npm test`, `npm run build`, and `npm run dev` succeed on a fresh clone where `frontend/public/data/amr_seed.json` does not yet exist.
- Make `frontend/scripts/ensure-seed.mjs` clearly distinguish between the synthetic fixture and the full CARD seed even after the fixture has been copied into `public/data/amr_seed.json`.
- Update `README.md`, `etl/README.md`, `frontend/README.md`, and `docs/going-public.md` to reflect that the repository permanently excludes CARD-derived data.

## Non-Goals

- Running `git filter-repo` or `git push --force` inside automated agent tasks.
- Changing any ETL parsing logic, Cypher query semantics, or UI behavior.

## Quality Gates

Every user story must pass:

- `python3 -m py_compile etl/*.py mcp/*.py`
- `python3 -m pytest etl/ -q`
- `python3 -m pytest mcp/ -q`
- `cd frontend && npm run typecheck`
- `cd frontend && npm run lint`
- `cd frontend && npm test`

The final story must additionally pass (with `frontend/public/data/amr_seed.json` deleted beforehand to prove clean-clone reproducibility):

- `rm -f frontend/public/data/amr_seed.json && cd frontend && npm test`
- `cd frontend && npm run build`
- `cd frontend && npm run build:mcp`
- `cd frontend && npm run budgets`
- `cd frontend && npm run smoke:preview`

---

## User Stories

### US-001: Ignore CARD-derived artifacts and clean root workspace clutter

**Description:** As a maintainer preparing to publish the repository, I want all CARD-derived files ignored and root-level stray files tidied so future commits never include licensed data or stray artifacts.

**Acceptance Criteria:**
- [ ] Update root `.gitignore` to include `frontend/public/data/amr_seed.json` and `*.pyc` (preserving existing rules for `etl/raw_data/`, `etl/output/`, `*.rl`, `frontend/dist-mcp/`, `__pycache__/`, and `.ralph-tui/*`).
- [ ] Untrack `frontend/public/data/amr_seed.json` from the Git index (`git rm --cached --ignore-unmatch frontend/public/data/amr_seed.json`) without deleting `frontend/src/db/__tests__/fixtures/seed.fixture.json`.
- [ ] Move root `prd-mcp.json` into `tasks/prd-mcp.json` (`git mv` if tracked, `mv` if untracked).
- [ ] Remove root `test_amr.rl` if present (`git rm -f --ignore-unmatch test_amr.rl` / `rm -f test_amr.rl`).
- [ ] Verify `git status --ignored` shows `frontend/public/data/amr_seed.json` (if present on disk), `etl/raw_data/`, and `etl/output/` under ignored files rather than staged/untracked changes.

### US-002: Harden `ensure-seed.mjs` and clean-clone `package.json` lifecycle hooks

**Description:** As a contributor cloning the repository for the first time, I want `npm test`, `npm run dev`, and `npm run build` to work immediately without crashing on a missing `amr_seed.json`, while clearly telling me whether I am running on synthetic fixture data or full CARD data.

**Acceptance Criteria:**
- [ ] Update `frontend/scripts/ensure-seed.mjs` so that when `frontend/public/data/amr_seed.json` already exists on disk, it inspects the seed (`seed.metadata.cardVersion` / `seed.metadata.counts` compared against `seed.fixture.json`) and logs `[seed] Using synthetic fixture at public/data/amr_seed.json (run python3 etl/fetch_card.py && python3 etl/build_amr_seed.py for full CARD data)` instead of falsely claiming `Using the real AMR seed` when the file is a previously copied fixture.
- [ ] Add `"predev": "node scripts/ensure-seed.mjs"`, `"prebuild": "node scripts/ensure-seed.mjs"`, and `"pretest": "node scripts/ensure-seed.mjs"` to `frontend/package.json` so fresh clones automatically materialize `public/data/amr_seed.json` from `seed.fixture.json` before Vite or Vitest runs.
- [ ] Verify `frontend/src/db/__tests__/seedLoader.realSeed.test.ts` passes both when `public/data/amr_seed.json` is freshly populated by `pretest` from `seed.fixture.json` and when populated by a full seed.
- [ ] Add or update a focused test verifying `ensure-seed.mjs` behavior for: (a) missing seed -> copies fixture + warns, (b) existing fixture copy -> keeps file + logs synthetic notice, and (c) existing full seed -> keeps file + logs real CARD version.

### US-003: Update documentation and runbooks for permanent zero-data Git policy

**Description:** As a user or open-source contributor, I want clear, accurate instructions for running the app with either synthetic data or locally built CARD data, without outdated "private phase" warnings.

**Acceptance Criteria:**
- [ ] Update root `README.md`:
  - Remove all statements saying `frontend/public/data/amr_seed.json` is committed during a "private phase".
  - State clearly under **Getting the data** and **Licensing & attribution** that zero raw or derived CARD data is stored in Git.
  - Provide a concise, copy-pasteable **Quickstart (Full CARD Data)** block covering all 3 artifacts in order:
    1. `python3 etl/fetch_card.py`
    2. `python3 etl/build_amr_seed.py`
    3. `python3 etl/build_relate_db.py --force` (for MCP users)
  - Document the zero-network **Quickstart (Synthetic Fixture)** workflow (`cd frontend && npm ci && npm run dev`).
- [ ] Check `etl/README.md` and `frontend/README.md` and align any references that still assume `amr_seed.json` is committed in Git.
- [ ] Update `docs/going-public.md` into a concise pre-push verification & history-scrub checklist covering *all* historical data paths (`frontend/public/data/amr_seed.json`, `test_amr.rl`, `etl/output/`, `etl/raw_data/`, `.ralph-tui/iterations/`, `.ralph-tui/reports/`).
- [ ] Delete `frontend/public/data/amr_seed.json`, run all Quality Gates from a clean state, and verify `test`, `build`, `build:mcp`, `budgets`, and `smoke:preview` all pass.

