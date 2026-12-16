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

## App vs. MCP widget

The app's full-bleed canvas and the MCP widget (`dist-mcp/mcp-widget.html`) mount the same shared explorer shell (`useExplorerState` + `ExplorerCanvas` → `GraphWorkspace`), so filters, the layout rule, display-option handling, protected nodes, the canvas overlays (graph key/legend, minimap, controls, hover tooltip, resistome field cards), and theming behave identically. Exactly three differences are allowed:

1. **Data source** — the app queries the in-browser Relate WASM database (`expandNodeNeighborhood`, `relateInspectorLoaders`); the widget replays MCP tool-result snapshots and calls the host's `expand_node` tool for expansions.
2. **Chrome** — the app adds the top navigation bar, the explorer sidebar (pathogen/antibiotic focus and comparison plus quick views), and the hydration overlays; the widget renders only the canvas. Canvas overlays are shared and appear in both.
3. **Theme source** — the app resolves saved choice → system → dark; the widget resolves the host's theme → system → dark.

Parity is guarded by `src/mcp/__tests__/explorerParity.test.tsx`, which renders both entry points with the same graph and asserts identical `GraphWorkspace` props apart from the documented data-source fields (`expansion` internals, `loaders`, `emptyStateDescription`, `as`).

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

1. **Canvas & Pathogens:** App hydrates to 100% and opens on a single pinned pathogen hub. Adding bacteria via **+ Compare** arranges them in poles/rings with shared resistance genes pulled between them; zooming in reveals CARD resistome field cards.
2. **Antibiotics:** Switch the sidebar to **Antibiotics**, then focus one drug class or use **+ Compare** to pin every connected pathogen on the same outer ring with shared genes and selected classes inside.
3. **Layer Pills & Layouts:** Toggling **Antibiotics**, **How it resists**, and **Spreadable only** updates the visible graph immediately without losing selections, and switching between Force-directed, Hierarchical, and Circular layouts re-fits cleanly.
4. **Inspector & Expansion:** Clicking a node opens the right-hand Inspector (with official CARD descriptions, ARO links, and prevalence breakdowns); its **Expand neighbors** button expands the node's 1-hop neighborhood.
5. **Theme:** The light/dark theme toggle persists across reloads.
