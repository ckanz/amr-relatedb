# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*

## Nov 28 2026 - US-003
- What was implemented: Atlas card previews now use hierarchical layout (`direction: 'right'`, `packing: 'bin'`) in `AtlasCard.tsx`. Added `disableWebWorkers` option to `AtlasToolbar.tsx` and passed it through `AtlasView.tsx`.
- Files changed: frontend/src/components/atlas/AtlasCard.tsx, frontend/src/components/atlas/AtlasToolbar.tsx, frontend/src/components/AtlasView.tsx
- **Learnings:**
  - Patterns discovered: The monorepo requires scoped `yarn` commands for testing/linting. State sharing via `ref` and `graphState` hook is a pattern for dual-panel NVL view (from US-002).
  - Gotchas encountered: Inconsistent file availability between `glob` results and actual filesystem checks (`ls`, `cat`) for `AtlasCard.tsx`, despite imports pointing to it. This indicates a potential caching or path resolution issue in the environment.
---

