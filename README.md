# AMR Graph Explorer

An interactive, browser-based explorer for antimicrobial resistance knowledge from CARD.

## Frontend

The frontend is a Vite, React, and TypeScript application in `frontend/`.

Install dependencies:

```sh
cd frontend
npm ci
```

Start the development server:

```sh
npm run dev
```

Run the quality checks:

```sh
npm run typecheck
npm run lint
npm run test
```

Create and preview a production build:

```sh
npm run build
npm run preview
```

## Size budgets

`npm run budgets` checks the production build in `frontend/dist/` and prints the raw and gzipped size of the seed JSON, all JavaScript assets combined, and all WASM assets combined. Run it after `npm run build`; CI runs the same check after every frontend build.

| Measurement | Warning | Failure budget |
| --- | --- | --- |
| Raw seed JSON | Over 9 MiB | Over 10 MiB |
| Gzipped seed JSON | — | Over 1 MiB |
| Raw WASM assets | — | Over 9 MiB |
| Gzipped JavaScript assets | — | Over 600 KiB |

The gzip measurements reflect the compressed payload downloaded from hosts such as GitHub Pages. Warnings report approaching seed growth without failing CI; exceeding any failure budget exits non-zero and fails the workflow. All budgets use binary units (1 KiB = 1,024 bytes; 1 MiB = 1,048,576 bytes).

To tune the budgets, edit the documented constants at the top of `frontend/scripts/check-budgets.mjs`. When adjusting the JavaScript budget, measure the gzipped total of `dist/assets/*.js` from a current production build, add approximately 25% headroom, and round up to the nearest 100 KiB. Record the new measurement beside the constant.

## Performance

The app records User Timing marks and measures for seed fetching, hydration, and time-to-interactive. After hydration completes, the browser console prints one summary line:

```text
[amr] seed fetch 85 ms, hydration 640 ms, interactive 910 ms
```

Results from the live deployment (record these after the first deploy):

| Measurement | Result | Target |
| --- | --- | --- |
| Full-dataset load (cold) | TBD | Recorded for trend tracking |
| Full-dataset hydration | TBD | Under 4 s |
| Time-to-interactive | TBD | Under 5 s |

The targets apply on a standard laptop. Node measured approximately 2.6 s for full-dataset hydration during development, and browsers are typically somewhat slower. Queries should remain under 300 ms in every filter combination.

## Deployment

The site is deployed to **GitHub Pages** by `.github/workflows/ci.yml`. As a one-time repository setting, select **Settings → Pages → Source: GitHub Actions**.

On every push to `main`, the ETL and frontend jobs run all quality gates. After they pass, the frontend job uploads `frontend/dist` with `actions/upload-pages-artifact`, and the `deploy` job publishes it with `actions/deploy-pages`. The deploy job then runs `node frontend/scripts/smoke-static.mjs` against the live URL, retrying up to five times ten seconds apart to verify `index.html`, the Relate WASM asset with `Content-Type: application/wasm`, and the seed JSON. Deployment never commits build output.

Live site: `https://<owner>.github.io/<repo>/`

For a pull request preview, download and extract the `frontend-dist` artifact from the CI workflow run. From `frontend/`, serve the extracted directory with Vite:

```sh
npx vite preview --outDir <dir>
```

Any static HTTP server can serve the same directory instead.
