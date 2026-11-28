# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*

## Nov 28 2026 - US-002
- What was implemented: Dual-panel NVL view for HARBORS and non-HARBORS relationships when both types are present, implemented in GraphCanvas.tsx.
- Files changed: frontend/src/components/GraphCanvas.tsx
- **Learnings:**
  - Patterns discovered: The existing NVL implementation supports sharing state (nodes, selectedNodeId, callbacks) across multiple instances via a shared `ref` and `graphState` hook, allowing shared hover/selection/click behavior for the dual-panel setup.
  - Gotchas encountered: The monorepo structure (Yarn 4) is difficult to validate with standard `yarn` or `pnpm` commands from the root, as no root `package.json` exists; checks must be scoped or run from within package directories.
---

