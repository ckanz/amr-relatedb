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

