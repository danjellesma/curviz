# Contributing to curviz

Thanks for your interest. curviz has one maintainer, so open an issue
before starting anything large; small fixes can go straight to a pull request.

## Scope

curviz is a viewer: it shows what is in a CUR export. It does not flag anomalies, give
recommendations, and it has no terminal output or command-line exports.

## Never share a real billing export

Do not commit, attach or paste a real CUR export, or anything derived from one (screenshots,
CSVs, cache files, account IDs, resource IDs). Reproduce problems with `uv run curviz --demo`
or the files in `tests/fixtures/`. `.gitignore` blocks `*.parquet` outside the fixtures.

## Setup

You need [uv](https://docs.astral.sh/uv/), and for frontend work Node and
[pnpm](https://pnpm.io/).

```bash
uv run curviz --demo                  # run the app on demo data
cd frontend && pnpm install           # once, for frontend work
```

The UI is a React app in `frontend/` built with Vite. `pnpm dev` serves it with hot reload and
proxies `/api` to the Python server, so run both: `uv run curviz <path> --no-open --port 8765`
in one terminal and `pnpm dev` in `frontend/` in another.

`pnpm build` writes the production files into `src/curviz/web/` and regenerates
`THIRD_PARTY_LICENSES.txt` from the bundled packages. Both are committed, so people using
curviz never need Node.

### Logo and artwork

`assets/curviz-logo.svg` is the full logo (mark plus wordmark), with fixed-color
`curviz-logo-light.svg` and `curviz-logo-dark.svg` for places that ignore `prefers-color-scheme`,
and `assets/curviz-mark.svg` is the mark alone. `assets/icon.svg` is the app icon;
`frontend/public/favicon.svg` and `frontend/src/components/Logo.tsx` draw the same thing, so
change all three together. `assets/social-preview.png` is the GitHub social preview, rendered at
1280×640 from `assets/social-preview.svg`.

## Before you open a pull request

Run every check that applies and make it pass:

```bash
uv run pytest
cd frontend && pnpm exec tsc --noEmit && pnpm exec vitest run && pnpm build
node ../scripts/smoke.mjs             # from frontend/, for UI changes; needs Playwright
```

- **Built assets are committed.** `pnpm build` writes `src/curviz/web/` and
  `THIRD_PARTY_LICENSES.txt`; commit the result. If those files conflict after a rebase, do
  not merge them by hand: run `pnpm build` again.
- **Content-Security-Policy is `default-src 'self'`.** No `style="…"` or inline `<style>` in
  markup, no `data:` URLs, no external fonts or CDNs, no network calls except `/api/*`.
- **Only `src/curviz/s3.py` uses the network**, and only for an `s3://` URL the user gave. Import
  boto3 inside its functions, because it is an optional extra. `tests/test_s3.py` runs a small S3
  server on loopback, so no test needs AWS.
- **Keep the token in `location.hash`.** Anything that rewrites the URL must preserve it.
- Put new logic in pure functions with unit tests; keep components thin.
- Do not add a dependency without asking in an issue first.
- For UI changes, look at the smoke screenshots in light and dark mode.

## Pull requests

- One change per pull request, titled like the history: `feat: …`, `fix: …`, `docs: …`.
- Add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for anything a user would
  notice.
- By contributing, you agree that your contribution is licensed under the
  [Apache License 2.0](LICENSE), as section 5 of the license describes.

Security problems go through [SECURITY.md](SECURITY.md), not a public issue. Everyone taking
part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
