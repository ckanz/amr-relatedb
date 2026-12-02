# Frontend
A Vite, React 19, and TypeScript application that runs the Relate Cypher engine and the CARD AMR graph entirely in the browser.

## Development

```sh
npm ci
npm run dev
```

A fresh clone contains no CARD data. `npm run dev` (like `npm test` and `npm run build`) runs `scripts/ensure-seed.mjs` first, which copies the synthetic fixture `src/db/__tests__/fixtures/seed.fixture.json` to `public/data/amr_seed.json` when it is absent. That is the default zero-network workflow and what CI uses.

To exercise the full CARD dataset instead, build it once from the repository root and then start the dev server:

```sh
python3 etl/fetch_card.py
python3 etl/build_amr_seed.py
cd frontend && npm run dev
```

`ensure-seed.mjs` leaves an existing `public/data/amr_seed.json` untouched and reports whether it is the synthetic fixture or a full CARD seed. No seed, raw archive, or Relate database is ever committed; see the root [README](../README.md#getting-the-data).

## Quality gates

```sh
npm run typecheck
npm run lint
npm run test
npm run build
```

## Static production smoke check

`npm run smoke:preview` builds the app, starts `vite preview` on port 4173, and verifies that the production output serves the application entry, the Relate WASM asset, and the AMR seed:

```sh
npm run smoke:preview
```

The underlying checker accepts any deployed base URL, including a path prefix, so Epic 3 can reuse it against GitHub Pages:

```sh
node scripts/smoke-static.mjs https://owner.github.io/amr-graph-explorer/
```

It checks that `index.html` returns 200, finds the JavaScript entry and the hashed `.wasm` asset, verifies the WASM `Content-Type` is `application/wasm`, and confirms that every seed collection length matches `metadata.counts`.

## Production smoke checklist

Run this checklist against the live deployment URL in a desktop browser with the developer console and Network panel visible. You can also use it against a local production build (`npm run build && npm run preview`).

- [ ] The live URL loads and the hydration overlay appears, advances through the hydration stages to 100%, and disappears when the database is ready.
- [ ] The superbug hub graph renders automatically on first load and shows five hub pathogens, each with its resistance genes and drug classes.
- [ ] Type a term such as `KPC` into the search box and confirm results replace the canvas; press Enter and confirm the search runs immediately.
- [ ] Try each preset (Superbug Hubs, Carbapenem Resistance, Efflux Pumps) and confirm it replaces the canvas with matching results.
- [ ] Turn **Priority pathogens only** off and confirm non-priority species can appear in results.
- [ ] Select a resistance gene such as KPC-2 and note the drawer's "Matching current filters: M of N". Set **Min prevalence** to `0% (all)` and enable **Include strict variants**; confirm M reaches its maximum here (strict-variant hits are a superset of perfect hits). Canvas results are capped (40/50/80 rows, ranked by prevalence), so the number of edges on the canvas does not necessarily grow.
- [ ] Change **Min prevalence** through `0.25%`, `1%`, and `5%` and confirm the matching counts and canvas results narrow as the threshold increases.
- [ ] Double-click a node and confirm its neighbors merge into the existing graph without moving the current nodes. Expanding a busy node (e.g. *Klebsiella pneumoniae*) shows an info banner that more neighbors exist; the same happens with the drawer's **Expand Neighbors** button.
- [ ] Click a node and confirm the inspector drawer opens with its label badge, name, properties, neighbor counts, matching count, and (for genes and pathogens) the prevalence breakdown table. Missing prevalence values render as `—`, and a resistance gene's ARO accession opens its CARD page in a new tab.
- [ ] Open KPC-2's drawer and confirm it shows the **Mobile resistance (plasmid-borne)** badge.
- [ ] Confirm plasmid-borne `HARBORS` edges are styled distinctly (purple, thicker) and appear in the canvas legend separately from ordinary `HARBORS` edges.
- [ ] With the drawer open, change a filter and confirm the drawer stays open when the node remains and its counts and breakdown refresh.
- [ ] Use the fit, zoom in, zoom out, and clear canvas controls and confirm they operate on the current graph.
- [ ] Toggle the theme, reload the page, and confirm the selected theme persists.
- [ ] After a search, preset, filter change, or expansion, confirm the telemetry badge shows the last query's `elapsed_ms` with one decimal place.
- [ ] Confirm the browser console shows no errors and no unhandled promise rejections occur.

Developer tools checks:

- [ ] In the Network tab, the `.wasm` request returns status 200 with `Content-Type: application/wasm`.
- [ ] In the Network tab, `data/amr_seed.json` returns status 200.
- [ ] In the Console, the `[amr] seed fetch … ms, hydration … ms, interactive … ms` timing line appears after hydration completes. Record these values in the root README's Performance table.
