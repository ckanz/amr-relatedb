# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- Query budget defaults belong in optional trailing `limit` parameters using `queryLimits(filters.maxNodes)`, so explicit limits still override the selected tier.
- Cypher parameter mappers explicitly allowlist filter fields; UI-only options such as `maxNodes` and graph display options must not be added to query parameters.
- Reuse exported aggregate helpers across views, then apply view-specific zero-row exclusion and ordering in memory so the underlying Cypher cannot drift.

---

## 2026-11-25 - US-001
- Added shared layout, maximum-node, and graph-display types and defaults; added the pure four-tier query limit lookup with runtime validation.
- Wired search, expansion, and superbug-hub default budgets to `filters.maxNodes`, including tier-aware expansion truncation notices and preserved explicit-limit overrides.
- Propagated `maxNodes` through reconstructed Atlas filters while preserving Atlas aggregate parameters and fixed 30-neighbor/100-relationship limits.
- Added lookup and mocked Cypher limit tests for all required tiers, invalid values, and explicit overrides.
- Files changed: `frontend/src/types/amr.ts`, `frontend/src/db/queryLimits.ts`, `frontend/src/db/queries.ts`, `frontend/src/hooks/useNodeExpansion.ts`, `frontend/src/components/AtlasView.tsx`, `frontend/src/components/AtlasCard.tsx`, `frontend/src/db/__tests__/queryLimits.test.ts`, `frontend/src/db/__tests__/queries.limits.test.ts`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Default parameters can reference earlier parameters, keeping tier-derived limits concise without changing explicit-call behavior.
  - Atlas components rebuild memoized filter objects, so newly required fields must be included in both the object and dependency list to avoid stale values.
  - The superbug-hub ranking query has no `$limit` parameter; its pathway budget appears in subsequent per-hub queries after division by the actual ranking row count.
  - `Object.hasOwn` validates tier keys safely, including values that would otherwise resolve through object prototypes.
---

## 2026-11-25 - US-002
- Added filter-aware Browse directory queries for all three dimensions by reusing the exported Atlas hub-summary aggregate, with Browse-specific zero-gene exclusion and deterministic sorting.
- Added bounded hub subgraphs that reuse neighborhood expansion and fetch a missing hub with one label-specific node query, plus strict resistance pathways that limit pathway rows before expanding mechanisms and return endpoint-only graphs when absent.
- Added fixture-backed Browse tests and one real-seed timing pass for every dimension; verified typecheck, lint, and the full frontend test suite.
- Files changed: `frontend/src/db/atlasQueries.ts`, `frontend/src/db/browseQueries.ts`, `frontend/src/db/__tests__/browseQueries.test.ts`, `.ralph-tui/progress.md`.
- **Learnings:**
  - Pathway truncation must be based on the pre-mechanism pathway set, not returned row count, because `OPTIONAL MATCH` can multiply rows for genes with multiple mechanisms.
  - Returning the selected gene id alongside graph entities allows truncation to count unique pathway genes without affecting graph transformation.
  - Real-seed Browse timings in the verification run were Pathogen 13.8 ms, DrugClass 123.4 ms, and Mechanism 56.2 ms.
---
