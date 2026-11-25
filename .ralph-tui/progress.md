# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- **Shared NVL styling:** All node/relationship visual encoding lives in `frontend/src/graph/nvlStyling.ts`. Import helpers/colors from there instead of re-declaring them in components. `LABEL_COLORS` stays in `frontend/src/types/amr.ts`.
- **Optional style overrides:** Styling helpers take an options object with defaults, e.g. `toNvlNode(node, { selectedNodeId = null, compact = false } = {})`. Use conditional object spread (`...(compact ? {} : { caption })`) so compact output truly omits keys rather than setting them to `undefined`.
- **Byte-identical assertions:** When refactoring object builders, assert both `toEqual(expected)` and `JSON.stringify(actual) === JSON.stringify(expected)` so key insertion order is preserved.
- **Component-local legend:** `GraphLegend` and its `NODE_LABELS` list intentionally stay in `GraphCanvas.tsx`; only colors/converters move to the shared module.
- **jsdom component tests:** Keep Vitest's global environment `node`. Component tests start with `// @vitest-environment jsdom`, then `import '../../test/setupDom'` for browser stubs (`matchMedia`, `ResizeObserver`, `IntersectionObserver`, `scrollTo`). Import `cleanup` and call `afterEach(cleanup)` explicitly because Vitest globals are off, so RTL auto-cleanup does not register. Avoid needing `@testing-library/jest-dom` by asserting with plain matchers (`document.body.contains(...)`).

---


## 2026-11-25 - US-001
- Extracted all NVL node/relationship styling into `frontend/src/graph/nvlStyling.ts`: color constants, `toHarborsPrevalence`, `toNvlNode` (with `selectedNodeId`/`compact` options), and `toNvlRelationship` (with `compact` option). `LABEL_COLORS` remains sourced from `types/amr.ts`.
- Updated `GraphCanvas.tsx` to import the shared helpers/colors and deleted its local copies. `GraphLegend` and its `NODE_LABELS` were left unchanged.
- Added `frontend/src/graph/__tests__/nvlStyling.test.ts` covering priority/non-priority sizing, selected state, plasmid vs non-plasmid HARBORS colors/widths, default relationship styling, compact caption/size/width behavior, prevalence normalization, and byte-identical Canvas-equivalent objects (including key order via `JSON.stringify`).
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (12 files / 80 tests), and `npm run build` all pass.
- **Learnings:**
  - `tsconfig.app.json` enables `verbatimModuleSyntax` and `noUnusedLocals`, so moved type imports must use `import type` and every stale import (`isPlasmidBorne`, `HarborsPrevalence`, `GraphNode`, `GraphRel`) has to be removed from `GraphCanvas.tsx`.
  - Object key insertion order matters for the "byte-identical" criterion; build the returned objects in the original order and omit compact captions with conditional spread.
  - Vitest runs in the `node` environment and picks up `src/**/__tests__`; no extra config is needed for pure TS helpers.
---

## 2026-11-25 - US-002
- Added React 19-compatible component-testing devDependencies to `frontend/package.json` and refreshed `frontend/package-lock.json`: `jsdom@^31.0.1`, `@testing-library/react@^16.3.3`, `@testing-library/dom@^10.4.2`, `@testing-library/user-event@^14.6.13`.
- Created `frontend/src/test/setupDom.ts` with jsdom-safe stubs for `window.matchMedia` (including add/remove listener APIs), `ResizeObserver`, `IntersectionObserver`, and `window.scrollTo`.
- Added `frontend/src/components/__tests__/componentSmoke.test.tsx`: opts into jsdom via docblock, imports `setupDom`, renders a Needle `ReadOnlyTag` plus an accessible button, asserts both are in the document, and clicks the button via `user-event`.
- Did not change `vite.config.ts`; the global Vitest environment remains `node`. Existing tests were untouched.
- Verified from `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` (13 files / 81 tests), and `npm run build` all pass.
- **Learnings:**
  - `setupDom.ts` can assign the browser stubs at module import time because Vitest creates the jsdom environment before loading test modules.
  - RTL's automatic cleanup only registers when a global `afterEach` exists. With Vitest globals disabled, tests must import `cleanup` and call `afterEach(cleanup)` themselves.
  - `@testing-library/jest-dom` was intentionally not added; the smoke test uses plain assertions so no extra matcher setup is required.
---
