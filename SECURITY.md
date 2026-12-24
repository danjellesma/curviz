# Security policy

curviz reads AWS billing data, so we treat any way it could leak that data as a security bug.

## Reporting a vulnerability

Report it privately through GitHub: on the repository page, open **Security → Report a
vulnerability**. Do not open a public issue, and do not attach a real billing export; describe
the problem, or reproduce it with `curviz --demo` or the files in `tests/fixtures/`.

You should get a reply within 7 days. Once a fix is released, the advisory is published and you
are credited unless you ask not to be.

## Supported versions

Only the latest release gets security fixes. Fixes land on the `main` branch first.

## What curviz promises

These are the properties a report can show to be broken:

- The server listens on `127.0.0.1` only, checks the `Host` header, and requires a per-run
  random token (kept in the URL fragment) on every `/api/*` request.
- The page runs under `Content-Security-Policy: default-src 'self'`: no inline scripts or
  styles, no external fonts, CDNs or network calls other than `/api/*`.
- No telemetry. curviz makes no outbound network requests unless it is given an `s3://` URL. Then
  it only lists and downloads objects under that URL, plus whatever sign-in the AWS configuration
  needs. It never writes to S3, and never stores or prints AWS credentials.
- SQL is built from whitelisted dimensions with parameterized values; user input is never
  spliced into a query.
- Billing data stays on the machine: the only files curviz writes are its cache (see the README)
  and exports you ask for. Files downloaded from S3 go to a folder only your user can read, inside
  the cache folder, and are deleted once they are summarized.

Out of scope: someone who already runs code as your user, or can read your cache folder or your
browser history, can read your billing data without going through curviz.
