# API Documentation

A small static site that publishes API reference docs for several projects. Each API is an OpenAPI spec in `specs/`, rendered in the browser with [Scalar](https://scalar.com/). A landing page lists every API.

**Live site:** https://api-documentation-iota.vercel.app

## What is in the repo

| Path | What it is |
| --- | --- |
| `index.html` | The landing page and the Scalar viewer, in one file. |
| `specs/*.json` | The OpenAPI specs, one per API. |
| `redoc.html` | The previous Redoc version of the site, kept as a rollback. |
| `scripts/generate-ts-samples.mjs` | Optional helper that adds TypeScript (fetch) code samples to the specs. |

There is no build step and no dependencies. Scalar is loaded from the jsDelivr CDN when a spec is opened.

## How it works

- **Landing page.** Open the site with no query string and `index.html` shows a card for each entry in its `SPECS` array.
- **Scalar view.** Each card links to `?spec=specs/<File>.json&n1=<first name>&n2=<second name>`. With a `spec` parameter, the page sets the header title from `n1` and `n2`, then loads Scalar and points it at that spec file.
- **Names.** If `n1` or `n2` is missing from the URL, the page uses the names from the matching `SPECS` entry.

Example: https://api-documentation-iota.vercel.app/?spec=specs/HR.json

## APIs currently listed

- E-Commerce (`specs/E-Commerce.json`)
- ERD Pro (`specs/ERDPro.json`)
- HR (`specs/HR.json`)
- Portfolio Dashboard (`specs/PortfolioDashboard.json`)
- Shipping Management System (`specs/ShippingManagementSystem.json`)

## Add a new API

1. Put the OpenAPI JSON file in `specs/`, for example `specs/Billing.json`.
2. Open `index.html` and add one line to the `SPECS` array:

   ```js
   { file: 'specs/Billing.json', n1: 'Billing', n2: 'API', desc: 'Short description shown on the landing page' },
   ```

   `n1` is the first part of the header title and `n2` is the second part, shown in a lighter colour.
3. If you also want it in the Redoc rollback page, add a line to the `SPECS` array in `redoc.html` too (it has no `desc` field).
4. Commit and push. The site redeploys on Vercel.

## Run locally

The page fetches spec files, so it needs to be served over HTTP. Opening `index.html` straight from disk will not work. From the repo root:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000. Any static file server works. You need internet access for the Scalar script and fonts.

## redoc.html

`redoc.html` is the earlier version of the site, built on [Redoc](https://github.com/Redocly/redoc). The site moved to Scalar, and this file stays as a rollback. It takes the same `?spec=` parameters, for example `/redoc.html?spec=specs/HR.json`. Keep its `SPECS` array in step with `index.html` if you want it to stay usable.

## TypeScript samples script

`scripts/generate-ts-samples.mjs` adds a "TypeScript (fetch)" code sample to every operation in the specs. It needs Node 18 or newer and rewrites the spec files in place:

```sh
node scripts/generate-ts-samples.mjs                 # every file in specs/
node scripts/generate-ts-samples.mjs specs/HR.json   # one file
```

It is safe to re-run. It replaces its own sample and keeps any others.

## License

MIT. See [LICENSE](LICENSE).
