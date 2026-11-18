# Ralph Progress Log

This file tracks progress across iterations. Agents update this file
after each iteration and it's included in prompts for context.

## Codebase Patterns (Study These First)

- Run `npm run typecheck` and `npm run build` sequentially in `frontend/`; both use the same TypeScript project build-info files. Lint and tests can run independently.

---

## [2026-11-18] - FE-001
- Scaffolded `frontend/` with the current Vite React 19 TypeScript setup, required Relate/NVL/Needle dependencies, Vitest, and ESLint.
- Added all six package scripts, current project-reference TypeScript configs, a minimal React app, and frontend install/dev/test/build documentation in the root `README.md`.
- Files changed: `README.md`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.ts`, `frontend/tsconfig*.json`, `frontend/eslint.config.js`, `frontend/index.html`, `frontend/.gitignore`, and `frontend/src/*`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` all pass.
- **Learnings:**
  - create-vite 9.3.4 currently scaffolds TypeScript 7 and Oxlint. This story requires ESLint, whose current typescript-eslint peer range excludes TypeScript 7, so TypeScript is pinned to 5.9.3 without bypassing peer checks.
  - With TypeScript 5.9, `moduleResolution: "nodenext"` also requires `module: "nodenext"` in `tsconfig.node.json`.
  - The production build preserves `public/data/amr_seed.json` under `dist/data/`.
---

## [2026-11-19] - FE-002
- Configured Vite with a relative base and Relate exclusion from dependency optimization, configured Vitest's Node environment, added a Node WASM initializer and real-engine smoke test, and referenced the WASM URL from the app so production emits the asset.
- Files changed: `frontend/vite.config.ts`, `frontend/tsconfig.app.json`, `frontend/src/App.tsx`, `frontend/src/test/initRelateNode.ts`, and `frontend/src/db/__tests__/wasm.smoke.test.ts`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` all pass. The build lists `dist/index.html`, `dist/data/`, `dist/assets/index-B-211s29.js`, `dist/assets/index-yP8UipI2.css`, and `dist/assets/relate_bg-OqjMHsfI.wasm`.
- **Learnings:**
  - `createRequire(import.meta.url).resolve('@relate/relate-wasm/relate_bg.wasm')` resolves the exported WASM file without a hard-coded `node_modules` path.
  - Because the app TypeScript config restricts `types`, Node-only test helpers require `node` alongside `vite/client` in `tsconfig.app.json`.
  - A referenced static `relate_bg.wasm?url` import in `App.tsx` makes Vite emit the hashed WASM asset into `dist/assets/`.
---

## [2026-11-19] - FE-003
- Added the complete seed, metadata, query-filter, label/color, Relate wire/envelope, and app graph TypeScript contracts.
- Implemented pure active-prevalence, plasmid-borne, and filter predicate helpers with unit tests covering mode selection, missing values, priority filtering, and threshold boundaries.
- Files changed: `frontend/src/types/amr.ts`, `frontend/src/db/filters.ts`, `frontend/src/db/__tests__/filters.test.ts`, and `.ralph-tui/progress.md`.
- Verified `npm run typecheck`, `npm run lint`, `npm run test` (2 files, 8 tests), and `npm run build` all pass.
- **Learnings:**
  - `Omit<HarborsEdge, 'from' | 'to'>` gives the filter helpers a reusable prevalence-only input type without duplicating the 12-property schema.
  - Keeping Relate and graph properties as `Record<string, unknown>` preserves arbitrary engine values without using `any`; consumers must narrow values before use.
---

