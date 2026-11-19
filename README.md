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

## Deployment

The site is deployed to **GitHub Pages** by `.github/workflows/ci.yml`. As a one-time repository setting, select **Settings → Pages → Source: GitHub Actions**.

On every push to `main`, the ETL and frontend jobs run all quality gates. After they pass, the frontend job uploads `frontend/dist` with `actions/upload-pages-artifact`, and the `deploy` job publishes it with `actions/deploy-pages`. The deploy job then runs `node frontend/scripts/smoke-static.mjs` against the live URL, retrying up to five times ten seconds apart to verify `index.html`, the Relate WASM asset with `Content-Type: application/wasm`, and the seed JSON. Deployment never commits build output.

Live site: `https://<owner>.github.io/<repo>/`

For a pull request preview, download and extract the `frontend-dist` artifact from the CI workflow run. From `frontend/`, serve the extracted directory with Vite:

```sh
npx vite preview --outDir <dir>
```

Any static HTTP server can serve the same directory instead.
