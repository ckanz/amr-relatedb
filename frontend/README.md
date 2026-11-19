# AMR Graph Explorer Frontend

A Vite, React 19, and TypeScript application that runs the Relate Cypher engine and the CARD AMR graph entirely in the browser.

## Development

```sh
npm ci
npm run dev
```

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

## Manual smoke checklist

Run `npm run build && npm run preview` (or `npm run dev`) and open the app in a desktop browser with the developer console visible.

- [ ] The loading overlay appears, advances through the hydration stages to 100%, and disappears when the database is ready. Record the hydration time: ______ seconds.
- [ ] The superbug hub graph renders automatically on first load and shows five hub pathogens, each with its resistance genes and drug classes.
- [ ] Type a term such as `KPC` into the search box and confirm results replace the canvas; press Enter and confirm the search runs immediately.
- [ ] Try each preset (Superbug Hubs, Carbapenem Resistance, Efflux Pumps) and confirm it replaces the canvas with matching results.
- [ ] Double-click a node and confirm its neighbors merge into the existing graph without moving the current nodes. Expanding a busy node (e.g. *Klebsiella pneumoniae*) shows an info banner that more neighbors exist; the same happens with the drawer's **Expand Neighbors** button.
- [ ] Toggle **Priority pathogens only** off and confirm non-priority species can appear in results.
- [ ] Select a resistance gene such as KPC-2 and note the drawer's "Matching current filters: M of N". Set **Min prevalence** to `0% (all)` and enable **Include strict variants**; confirm M reaches its maximum here (strict-variant hits are a superset of perfect hits). Canvas results are capped (40/50/80 rows, ranked by prevalence), so total edge counts on the canvas do not necessarily grow.
- [ ] Change **Min prevalence** through `0.25%`, `1%`, and `5%` and confirm the matching counts and canvas results narrow as the threshold increases.
- [ ] Run the Efflux Pumps preset, then toggle **Priority pathogens only** off; confirm the set of efflux genes changes (only genes found in a pathogen that passes the filters are shown).
- [ ] Click a node and confirm the inspector drawer opens with its label badge, name, properties, neighbor counts, matching count, and (for genes and pathogens) the prevalence breakdown table.
- [ ] Confirm missing prevalence values render as `—` and that a resistance gene's ARO accession opens its CARD page in a new tab.
- [ ] With the drawer open, change a filter and confirm the drawer stays open when the node remains and its counts and breakdown refresh.
- [ ] Use the fit, zoom in, zoom out, and clear canvas controls and confirm they operate on the current graph.
- [ ] Toggle the theme, reload the page, and confirm the selected theme persists.
- [ ] Confirm the telemetry badge shows the last query's elapsed time with one decimal place after searches, presets, filter changes, and expansions.
- [ ] Confirm the browser console shows no errors, and no unhandled promise rejections occur.
