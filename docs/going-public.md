# Going public without CARD-derived data

**This is a manual maintainer runbook, not part of normal development or CI.** Automated agent tasks must never run `git filter-repo`, `git push --force`, or rewrite Git history: doing so breaks `ralph-tui` session tracking. Complete these steps once, by hand, before changing repository visibility.

The working tree already follows the permanent zero-data policy: `.gitignore` covers every CARD artifact and the synthetic fixture is the clean-clone default. This runbook removes data that **already exists in the commit history** and verifies the result.

## 0. Inventory the historical data paths

At minimum, history may contain these paths. Confirm each one against the repository before rewriting:

| Path | Why it must be purged |
| --- | --- |
| `frontend/public/data/amr_seed.json` | ~8 MB derived CARD seed |
| `test_amr.rl` | Relate database built from the seed |
| `etl/output/` | Persistent Relate databases (`*.rl`) |
| `etl/raw_data/` | Downloaded/extracted CARD archives and TSVs |
| `.ralph-tui/iterations/` | Agent transcripts that may quote CARD data |
| `.ralph-tui/reports/` | Agent reports that may quote CARD data |

## 1. Pre-push verification

Run these from a clean working tree on the branch you intend to publish:

```sh
git status --ignored --short
git check-ignore -v frontend/public/data/amr_seed.json etl/raw_data etl/output
```

Expected: the seed (if present on disk), `etl/raw_data/`, and `etl/output/` are reported as **ignored**, not staged or untracked. Run the project's quality gates (root README → Quality gates) and confirm they pass with `frontend/public/data/amr_seed.json` deleted.

## 2. Decide the public data policy

**Decision (2026-12-07): no public deployment.** The repository is published as source code only. GitHub Pages must not be enabled: do not set **Settings → Pages → Source** to GitHub Actions, and the Pages configuration, artifact upload, and `deploy` job have been removed from `.github/workflows/ci.yml`. CI still runs every quality gate and uploads a fixture-based `frontend-dist` artifact for pull-request previews.

The repository stores **zero** raw or derived CARD data. Each user generates their own seed locally with `npm run seed:ensure` (synthetic fixture) or the ETL scripts (real CARD data, subject to CARD's terms and attribution requirements).

Serving the real seed publicly would redistribute CARD-derived data and is a separate, explicit maintainer decision. Do not publish the real seed publicly without making that choice deliberately.

## 3. Back up the complete repository

Keep this mirror private and outside the working tree:

```sh
git clone --mirror . ../amr-graph-explorer-backup.git
```

## 4. Install git-filter-repo

```sh
pip install git-filter-repo
```

or:

```sh
sudo apt install git-filter-repo
```

## 5. Purge historical data paths

From a clean working tree at the repository root:

```sh
git filter-repo --invert-paths \
  --path frontend/public/data/amr_seed.json \
  --path test_amr.rl \
  --path etl/output/ \
  --path etl/raw_data/ \
  --path .ralph-tui/iterations/ \
  --path .ralph-tui/reports/ \
  --force
```

`git filter-repo` removes the `origin` remote and may delete the seed from the working tree. It does not affect the untracked `etl/raw_data/` directory. Regenerate the local seed when you need it again:

```sh
python3 etl/build_amr_seed.py
```

## 6. Verify that no matching object remains

Both commands must print nothing:

```sh
git log --all --oneline -- frontend/public/data/amr_seed.json test_amr.rl etl/output etl/raw_data
git rev-list --all --objects | grep -E 'amr_seed\.json|test_amr\.rl|etl/(raw_data|output)/|\.ralph-tui/(iterations|reports)/'
```

`git filter-repo` already expires reflogs and repacks. An additional aggressive local cleanup is optional:

```sh
git reflog expire --expire=now --all && git gc --prune=now --aggressive
```

## 7. Publish the cleaned history

### Recommended: publish to a new public repository

Create a new public repository, add it as `origin`, and publish all branches and tags:

```sh
git remote add origin <new-public-repository-url>
git push -u origin --all
git push origin --tags
```

A new repository avoids leftovers in the old one, including workflow artifacts (whose build output may contain the seed), pull-request refs, and cached views.

### Alternative: make the existing repository public

Re-add the existing repository as `origin`, then force-push the rewritten branches and tags:

```sh
git remote add origin <existing-repository-url>
git push origin --force --all
git push origin --force --tags
```

Before changing visibility:

1. Delete all old workflow runs and artifacts.
2. Confirm that no pull requests or forks reference the old commits.
3. Account for cached views and other copies of the old repository.
4. Only then switch the repository to public.

GitHub may keep unreferenced objects reachable by commit SHA even after a force-push. Contact GitHub Support to purge those objects; changing visibility alone does not guarantee their removal.

## 8. Post-publish expectations

The root README already documents the permanent workflow: the seed stays gitignored, each contributor builds it locally, and `npm run seed:ensure` falls back to the synthetic fixture when it is absent. ETL runs remain manual.

Keep the mirror backup private, re-run the full local gates, and confirm the zero-data policy before switching the repository to public.
