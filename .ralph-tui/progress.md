# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

*Add reusable patterns discovered during development here.*
**Reusable Pattern:** Using component state (e.g., `zoom`) to conditionally derive `renderer` ('webgl' or 'canvas') and injecting it into `nvlOptions` ensures smooth renderer switching without losing node positions, preserving the requirement `retainPositions = true`.

---

## Sat Nov 28 2026 - US-001
- What was implemented: Automatic canvas to WebGL renderer switch when zoom exceeds 1x.
- Files changed: frontend/src/components/GraphCanvas.tsx
- **Learnings:**
  - Patterns discovered: Using component state (e.g., `zoom`) to conditionally derive `renderer` and inject it into `nvlOptions` maintains `retainPositions = true`.
  - Gotchas encountered: Type system in dependency (`@neo4j-nvl/base`) required a type assertion (`as 'webgl' | 'canvas'`) in `GraphCanvas.tsx` to satisfy `tsc`.
---