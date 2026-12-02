# Going public without CARD-derived data
This is the maintainer runbook for Manual Step 6. Complete it **before changing repository visibility or publishing a public deployment**. The derived seed remains committed during the private phase; this procedure is intentionally not part of normal development or CI.

`frontend/public/data/amr_seed.json` is approximately 8 MB and is derived from CARD. Running `git rm frontend/public/data/amr_seed.json` only removes it from a new commit: every earlier commit still contains the file and can expose it. The history must be rewritten instead.

## 1. Decide the public demo data policy

Before the first public deploy, decide whether the public GitHub Pages site should serve:

1. the synthetic fixture only (the default after this scrub);
2. the real seed, built during deployment by a future follow-up workflow that runs the ETL (this still redistributes CARD-derived data, requires CARD to be reachable, and fails deployment when it is not); or
3. no public deployment.

Do not publish the real seed publicly without explicitly choosing that outcome.

## 2. Back up the complete repository

... [rest of the document should be updated to reflect the zero-data policy is the standard, not an exception] ...

*Note: Following the zero-data policy means `frontend/public/data/amr_seed.json` is untracked (via `.gitignore`) and the synthetic fixture (`frontend/src/db/__tests__/fixtures/seed.fixture.json`) is the default for all automated runs.*

This is the maintainer runbook for Manual Step 6. Complete it **before changing repository visibility or publishing a public deployment**. The derived seed remains committed during the private phase; this procedure is intentionally not part of normal development or CI.

`frontend/public/data/amr_seed.json` is approximately 8 MB and is derived from CARD. Running `git rm frontend/public/data/amr_seed.json` only removes it from a new commit: every earlier commit still contains the file and can expose it. The history must be rewritten instead.

## 1. Decide the public demo data policy

Before the first public deploy, decide whether the public GitHub Pages site should serve:

1. the synthetic fixture only (the default after this scrub);
2. the real seed, built during deployment by a future follow-up workflow that runs the ETL (this still redistributes CARD-derived data, requires CARD to be reachable, and fails deployment when it is not); or
3. no public deployment.

Do not publish the real seed publicly without explicitly choosing that outcome.

## 2. Back up the complete repository

From the repository root, create a mirror backup outside the working tree and keep it private:

```sh
git clone --mirror . ../amr-graph-explorer-backup.git
```

## 3. Install git-filter-repo

Use either installation method:

```sh
pip install git-filter-repo
```

or:

```sh
sudo apt install git-filter-repo
```

## 4. Purge the seed and historical ralph logs

From a clean working tree at the repository root, run:

```sh
git filter-repo --invert-paths --path frontend/public/data/amr_seed.json --path .ralph-tui/iterations/ --path .ralph-tui/reports/ --force
```

The ralph iteration logs and reports are untracked now, but older commits may contain excerpts of CARD data, so they are purged as well.

`git filter-repo` removes the `origin` remote and may delete the seed from the working tree. It does not affect the untracked `etl/raw_data/` directory. Regenerate the local seed from those raw inputs when needed:

```sh
python3 etl/build_amr_seed.py
```

## 5. Ignore the regenerated seed

Append the seed path to `.gitignore`, then commit only that ignore-rule change:

```sh
printf '\nfrontend/public/data/amr_seed.json\n' >> .gitignore
git add .gitignore
git commit -m "Ignore generated AMR seed"
```

The seed can now exist locally for development without being committed again. `npm run seed:ensure` uses it when present and otherwise installs the synthetic fixture.

## 6. Verify that no matching object remains

Both commands must print nothing:

```sh
git log --all --oneline -- frontend/public/data/amr_seed.json
git rev-list --all --objects | grep amr_seed.json
```

`git filter-repo` already expires reflogs and repacks the repository. An additional aggressive local cleanup is optional:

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

A new repository avoids leftovers in the old one, including workflow artifacts (whose `dist/` output contains the seed), pull-request refs, and cached views.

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

## 8. Switch to the public-phase workflow

After publication, the root README's **Updating CARD data** instructions use the public-phase workflow: the seed remains gitignored, each contributor builds it locally, and `npm run seed:ensure` falls back to the synthetic fixture when the real seed is absent. ETL runs remain manual.

Keep the mirror backup private. Run the full local gates and review the public demo data decision before triggering the first public deployment.
