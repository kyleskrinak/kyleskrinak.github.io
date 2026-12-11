# Visual Regression Testing

## Status
✅ **ACTIVE** — CI gate on PRs to `develop`. The repo tracks the baselines.

## Overview
Playwright visual regression tests for key pages. The repo tracks the baselines in `tests/visual/visual-regression.spec.ts-snapshots/` (`snapshotPathTemplate` drops the OS suffix from filenames but keeps `{-projectName}`, so baselines stay per-project — it does not make the pixels themselves OS-agnostic; the baselines must come from the Playwright Docker image that CI runs, see below). The `pr-visual-check.yml` workflow runs them as a gate on all PRs targeting `develop`.

## Local Development

### Commands
```bash
npm run test:visual                  # Run natively (host fonts; macOS shows false diffs)
ALLOW_NATIVE_BASELINE=1 npm run test:visual:baseline   # Host-rendered baselines (local iteration only — do not commit; the env var is required only off Linux)
npm run test:visual:docker           # Run tests in a container matching CI's Ubuntu font rendering
npm run test:visual:baseline:docker  # Generate baseline snapshots matching CI (use this before committing)
npm run test:visual:report           # View HTML report
```

The site loads one web font, Google Sans Code, but macOS and Ubuntu rasterize its glyphs differently, and a glyph the font lacks falls back to whatever fonts the machine has. Baselines from the bare `test:visual:baseline` reflect the host's rendering and will fail CI whenever the host doesn't match the image (e.g., macOS), even with no real visual change. CI's visual step runs `npm run test:visual:docker` in that image, so every baseline you commit must come from the `:docker` variant. A guard in `tests/global-snapshot-guard.ts` refuses baseline-overwriting runs on a non-Linux host, reading Playwright's own parsed mode so no command-line spelling can evade it -- the npm scripts, `npm run test:visual -- --update-snapshots`, and a bare `npx playwright test -u` alike. The guard refuses only the `all` and `changed` modes; `missing` is the default for every ordinary run, so refusing it would block local testing. Because `missing` still *creates* a baseline where none exists (a new or renamed test), `tests/global-snapshot-teardown.ts` compares the snapshot files before and after each run, deletes anything the run created, and fails. No host-rendered PNG survives a run for you to commit. Set `ALLOW_NATIVE_BASELINE=1` to override deliberately. See `tests/visual/README.md#baseline-management` for details.

## Test Coverage
- Screenshots of 8+ key pages
- Multiple viewport sizes (mobile: 320px-414px, tablet: 768px, desktop: 1920px)
- Responsive design validation

## Workflows

### For Developers
1. Make UI changes
2. Run `npm run test:visual:docker` locally
3. If diffs are expected, run `npm run test:visual:baseline:docker` to update snapshots against CI's Ubuntu font rendering, then commit the updated files in `tests/visual/visual-regression.spec.ts-snapshots/`

## Technical Details

See also:
- `/tests/visual/visual-regression.spec.ts` - Test implementation
- `/.github/workflows/pr-visual-check.yml` - CI gate workflow
- `playwright.config.ts` - `snapshotPathTemplate` removes OS suffix for cross-platform compatibility
- Docker runs mount container-only volumes over `node_modules` and `.astro`, so the container
  never reads or writes the host's Linux-incompatible modules or its Astro preview record
