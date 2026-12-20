## What and why

<!-- What this changes and why. Link the issue or plan chunk if there is one. -->

## Checks

- [ ] `uv run pytest`
- [ ] `cd frontend && pnpm exec tsc --noEmit && pnpm exec vitest run && pnpm build` (frontend changes; built assets committed)
- [ ] `node ../scripts/smoke.mjs` from `frontend/`, and I looked at the light and dark screenshots (UI changes)
- [ ] `CHANGELOG.md` updated under `[Unreleased]` (user-visible changes)
- [ ] No real billing export or anything derived from one in the diff, screenshots or description
