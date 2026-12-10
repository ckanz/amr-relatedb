# Frontend (`amr-graph-explorer-frontend`)

React 19, TypeScript, Needle (`@neo4j-ndl/*`), and NVL (`@neo4j-nvl/*`) web explorer powered in-browser by `@relate/relate-wasm`. Also builds the single-file interactive widget (`dist-mcp/mcp-widget.html`) served by the Python MCP server.

## Quickstart

```sh
npm ci
npm run dev
```

`predev`, `prebuild`, and `pretest` automatically run `scripts/ensure-seed.mjs`:
* If `public/data/amr_seed.json` is missing, it copies the synthetic fixture (`src/db/__tests__/fixtures/seed.fixture.json`) so clean clones work offline out of the box.
* If you have built the full CARD seed via `etl/fetch_card.py` and `etl/build_amr_seed.py`, it leaves your seed untouched.

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start local Vite dev server |
| `npm test` | Run Vitest unit and component suites |
| `npm run typecheck` | Run TypeScript project references check (`tsc -b --noEmit`) |
| `npm run lint` | Run ESLint |
| `npm run build` | Build standalone web app into `dist/` |
| `npm run build:mcp` | Build and validate single-file MCP widget (`dist-mcp/mcp-widget.html`) |
| `npm run budgets` | Check JS, WASM, and seed raw/gzip size budgets against `dist/` |
| `npm run smoke:preview` | Build, start `vite preview`, and verify entry JS, `.wasm` MIME type, and seed JSON |

## Quick Manual Smoke Check

When testing UI changes locally (`npm run dev` or `npm run preview`):

1. **Canvas & Pathogens:** App hydrates to 100% and opens on a single pinned pathogen hub. Adding 2–6 bacteria via **+ Compare** arranges them in poles/rings with shared resistance genes pulled between them.
2. **Layer Pills & Layouts:** Toggling **Antibiotics**, **How it resists**, and **Spreadable only** updates the visible graph immediately without losing selections, and switching between Force-directed, Hierarchical, and Circular layouts re-fits cleanly.
3. **Inspector & Expansion:** Clicking a node opens the right-hand Inspector (with CARD ARO links on genes and prevalence breakdowns); its **Expand neighbors** button expands the node's 1-hop neighborhood.
4. **Atlas & Theme:** Switching to **Atlas** renders paginated mini-graph cards that open in Canvas when clicked; light/dark theme toggle persists across reloads.
