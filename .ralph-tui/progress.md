# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*

- Keep query/directory primitives in `frontend/src/db` and generic guards in `frontend/src/utils`; preserve deterministic name-then-ID tie-breaks and keep UI-only filters such as `maxNodes` out of Cypher parameters.

---

## 2026-11-26 - US-001
- Consolidated Cypher filter mapping, case-insensitive name/ID sorting, and the non-array object record guard into shared modules; updated query, Atlas, Browse, transform, and MCP widget consumers without changing behavior.
- Added focused Vitest coverage for query parameter selection, comparator behavior, and record guard edge cases.
- Files changed: `frontend/src/db/queryParams.ts`, `frontend/src/db/sorting.ts`, `frontend/src/utils/typeGuards.ts`, their three new test files, `frontend/src/db/queries.ts`, `frontend/src/db/atlasQueries.ts`, `frontend/src/db/browseQueries.ts`, `frontend/src/db/transform.ts`, `frontend/src/mcp-widget.tsx`, and `.ralph-tui/progress.md`.
- **Learnings:**
  - The shared query mapper must deliberately omit `maxNodes`; query-specific IDs, terms, and limits are added by each caller.
  - Name sorting intentionally returns equality for case-only differences so callers can apply the lexicographic ID tie-break; preserving the original comparison logic avoids locale-dependent ordering changes.
  - The generic record guard accepts any non-null, non-array object; widget-specific graph and filter validation remains in `mcp-widget.tsx`.
  - Verification: `npm run typecheck`, `npm run lint`, and `npm test` all pass (31 test files, 211 tests).
---
