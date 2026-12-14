# Visual Regression Testing

Playwright-based visual regression tests to catch unintended changes in layout, styling, and responsive design across different environments (local and production).

## Quick Start

### 1. Create Baseline Screenshots (First Time)
```bash
npm run test:visual:baseline:docker
```
This generates reference screenshots in `tests/visual/visual-regression.spec.ts-snapshots/` inside the Playwright Docker image that `pr-visual-check.yml` also runs (Ubuntu, same Playwright version). **Use this command, not the bare `npm run test:visual:baseline`, whenever you'll commit the result** — the site's Google Sans Code web font is the same file on every host, but macOS and Ubuntu rasterize its glyphs differently, so baselines from a host outside that image (e.g., macOS) fail CI even with no real visual change. See [Baseline Management](#baseline-management) below.

### 2. Run Tests Against Local Dev
```bash
npm run test:visual:docker
```
Compares current rendering against baselines inside the same container that CI's visual
step runs. The bare `npm run test:visual` starts the preview server on port 4322 and renders
with the host's fonts, so on macOS it reports diffs that aren't regressions. It also calls
Playwright directly, so it does **not** carry the preview-server guard that
[Troubleshooting](#a-preview-server-is-live-on-port-n-which-blocks-this-run) describes — if a stray
`astro preview` is running, it reports a 180s `webServer` timeout instead of the real cause.

### 3. Verify Production After Launch
```bash
npm run test:production -- --project=visual-*
```
Tests against production URL. Should match baselines.

## Available Commands

```bash
# Local, host fonts (macOS shows false diffs; use test:visual:docker)
npm run test:visual

# Create/update baselines matching CI's Ubuntu font rendering (use this to commit)
npm run test:visual:baseline:docker

# Run against a container matching CI, without updating baselines
npm run test:visual:docker

# Create/update baselines from local macOS rendering (fast iteration only — do not commit the result).
# A guard refuses the run unless ALLOW_NATIVE_BASELINE=1, so pixels the host renders cannot land in a commit by accident.
ALLOW_NATIVE_BASELINE=1 npm run test:visual:baseline

# Test against production (kyle.skrinak.com)
npm run test:production -- --project=visual-*

# View HTML report of last test run
npm run test:visual:report

# Or use the shell script directly
./scripts/visual-test.sh local              # Local, host fonts (macOS shows false diffs; use docker)
./scripts/visual-test.sh production         # Production
./scripts/visual-test.sh baseline           # Create baselines from this host (fast iteration only; needs ALLOW_NATIVE_BASELINE=1 off Linux)
./scripts/visual-test.sh docker             # Test in a container matching CI's OS/fonts
./scripts/visual-test.sh docker-baseline    # Create/update baselines from that container (use for commits)
./scripts/visual-test.sh compare            # View report
```

## What the Tests Cover

### Pages
- ✓ Home page (desktop & mobile)
- ✓ Blog archive
- ✓ Individual blog posts (multiple examples)
- ✓ Tag pages
- ✓ About page
- ✓ Workflow page, with its flowchart
- ✓ Search page
- ✓ Archives page
- ✓ Resume page

### Viewports
- ✓ Mobile Small (320x568 - iPhone SE)
- ✓ Mobile Large (414x896 - iPhone 11 Pro Max)
- ✓ Tablet (768x1024 - iPad)
- ✓ Desktop (1920x1080)

### Features
- ✓ Hero image rendering
- ✓ OG images: the site card (`/og.png`), two post cards that satori renders (a wrapping title and a non-ASCII title), and one hero post's card (the hero above the author's name), which the tests fetch through each page's `og:image` tag (desktop project only, since they don't vary by device)
- ✓ Image optimization validation
- ✓ Responsive design at all breakpoints
- ✓ Layout consistency

## Pre-Launch Checklist

### 48 Hours Before Launch
```bash
# 1. Generate baselines matching CI (Ubuntu, via Docker)
npm run test:visual:baseline:docker

# 2. Verify all local tests pass
npm run test:visual:docker

# 3. Review HTML report
npm run test:visual:report
```

### Launch Day
```bash
# 1. Deploy to production
# 2. Production should use base path "/"
# 3. Run visual tests against production
npm run test:production -- --project=visual-*

# 4. Production should match local baselines (same base path "/")
npm run test:visual:report

# 5. Spot-check key URLs:
#    - https://kyle.skrinak.com/ (home)
#    - https://kyle.skrinak.com/posts/ (blog archive)
#    - Test Jekyll redirects: https://kyle.skrinak.com/2025/09/19/modernizing-an-old-jekyll-blog-with-github-actions-and-ai/
```

### Post-Launch
```bash
# Run weekly to catch regressions
npm run test:production -- --project=visual-*

# Compare to baseline report
npm run test:visual:report
```

## Understanding Test Results

### Passing Tests ✓
Each page screenshot differs from its baseline by at most 100 pixels (`PAGE_MAX_DIFF_PIXELS` in the spec). Playwright's default per-pixel threshold already ignores faint antialiasing differences.

### Failing Tests ✗
The test found visual differences. Options:
1. If unintended: Debug and fix the regression
2. If intentional: Update baselines with `npm run test:visual:baseline:docker` (use the Docker variant for anything you'll commit — see [Baseline Management](#baseline-management))

### HTML Report
After tests run, view detailed results:
```bash
npm run test:visual:report
```

Shows:
- Side-by-side comparison of baseline vs actual
- Diff highlighting what changed
- Device and viewport details
- Pass/fail status for each test

## Debugging Failed Tests

### View the Failure
```bash
npm run test:visual:report
```
Opens interactive HTML showing pixel-perfect differences.

### Debug in Browser
```bash
npx playwright test --debug
```
Opens Playwright Inspector for interactive debugging.

### Update if Intentional
```bash
npm run test:visual:baseline:docker
```
Re-generates screenshots as new baselines (after code changes), and renders them on Ubuntu to match CI.

## Environment-Specific Testing

### Important: Base Path Configuration

`astro.config.ts` sets no `base`, as AstroPaper's config does, so local and production both use Astro's default base path, `/`, and render identically.

### Baseline Management

The repo tracks the baselines. `snapshotPathTemplate` in `playwright.config.ts` omits the OS suffix but keeps `{-projectName}`, so each Playwright project (`visual-desktop`, `visual-mobile`) still resolves its own baseline file — the template drops only the platform-specific part, and that isn't the same as matching pixels. The site loads one web font, Google Sans Code (the Fonts API entry in `astro.config.ts`), so macOS and Ubuntu draw the same glyphs, but each OS rasterizes them differently. On 2026-11-03, native macOS and Docker renders of four `visual-desktop` pages (home, a post, a tag page, and the resume) matched in height, while 5–10% of their pixels differed, far beyond the 100-pixel `PAGE_MAX_DIFF_PIXELS` limit. `pr-visual-check.yml` runs its visual step through the `docker` mode below, so baselines must come from the same image (via the `docker-baseline` mode) to compare cleanly against CI — a baseline that macOS renders natively fails CI's pixel comparison even with zero real visual change. (The 2026-11-03 measurement covered Chromium only; generating the WebKit/`visual-mobile` baselines the same way keeps both projects consistent.) The runner's own Ubuntu doesn't match the image either: on 2026-12-09, WebKit on the `ubuntu-latest` runner drew the workflow page's `<summary>` marker, a glyph the web font lacks, from a different fallback font and missed the baseline by 1,316 pixels.

```
tests/visual/visual-regression.spec.ts-snapshots/  # The repo tracks these
  ├── about-desktop-visual-desktop.png       # {arg}-{project}.png (no OS suffix)
  ├── blog-archive-desktop-visual-desktop.png
  ├── home-page-desktop-visual-desktop.png
  └── ... (46 baseline images: 21 screenshots × 2 projects, plus 4 desktop-only OG images)
```

**Baseline Workflow:**
- **`pr-visual-check.yml`** gates PRs to `develop` by comparing against the repo's baselines
- **Updating baselines for commit**: run `npm run test:visual:baseline:docker` (runs the official `mcr.microsoft.com/playwright:v<version>-noble` image, whose version matches the `@playwright/test` version that npm installed, matching CI's Ubuntu font rendering), then commit the new images
- **Quick local iteration** (not for commit): `ALLOW_NATIVE_BASELINE=1 npm run test:visual:baseline` regenerates from macOS rendering — fine for eyeballing a change locally, but don't commit the result or CI will fail on text-rendering differences. Without the env var the run refuses. The guard is not the npm script: `tests/global-snapshot-guard.ts` runs as `globalSetup` and reads `config.updateSnapshots`, the update mode that Playwright itself parsed, so `npm run test:visual -- --update-snapshots` and every spelling of `npx playwright test -u` alike meet a refusal on a non-Linux host. The guard refuses only the overwriting modes (`all`, `changed`) by mode; `missing` is the default for ordinary runs and refusing it would block local testing. It can still create a baseline for a new test or a test whose name changed, so `tests/global-snapshot-teardown.ts` deletes any snapshot the run created and fails the run -- it also deletes a `-snapshots` directory that the cleanup empties, and leaves alone any directory that still holds baselines the repo tracks. The one way to overwrite the repo's baselines from macOS is a deliberate `ALLOW_NATIVE_BASELINE=1`.

**Test commands:**

```bash
# Generate baselines matching CI (Ubuntu, via Docker) — use this before committing
npm run test:visual:baseline:docker

# Verify against those baselines in the same Ubuntu container, without updating them
npm run test:visual:docker

# Test production against baselines (base = "/" at kyle.skrinak.com)
npm run test:production -- --project=visual-*
```

**Expected behavior:**
- Local and production should match baselines (identical rendering with base = "/")
- Failures indicate unintended visual regressions

### Testing Multiple Browsers
Config includes Chromium and mobile browsers. To test Firefox:
Edit `playwright.config.ts` and add:
```typescript
{
  name: 'firefox',
  use: { ...devices['Desktop Firefox'] },
}
```

### Testing Dark Mode
Add to tests to simulate dark theme:
```typescript
await page.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  localStorage.setItem('theme', 'dark');
});
```

### Testing Different Languages
If the site adds multi-language support:
```typescript
await page.goto('/?lang=es'); // Spanish
await page.goto('/?lang=fr'); // French
```

## CI/CD Integration

Visual regression runs automatically via `.github/workflows/pr-visual-check.yml` on every PR targeting `develop`. The workflow builds the site with production settings, runs the SEO tests in Chromium on the runner, runs `npm run test:visual:docker` against the repo's baselines, and uploads diff artifacts on failure. The docker mode builds the site again inside the Playwright image that renders the baselines.

## Troubleshooting

### Tests timeout or hang
```bash
# Increase timeout in playwright.config.ts
timeout: 60000 // 60 seconds
```

### Images not loading in screenshots
- Ensure page has fully loaded with `waitForLoadState('networkidle')`
- Add explicit wait: `await page.waitForTimeout(2000)`

### Flaky tests on CI
- Disable animations: `prefers-reduced-motion: reduce`
- Find what varies before raising `PAGE_MAX_DIFF_PIXELS`. Docker renders match their baselines exactly, so a count that changes between runs points to the page or the test. A test that scrolls must return to the top before its screenshot, because the scroll-progress bar and the back-to-top button follow the scroll position (see `waitForCardImagesLoaded`).
- Retry on CI: Set `retries: 2` in config

### "A preview server is live on port N, which blocks this run"

The visual suite serves the production build on **port 4322** (`tests/test-utils.ts` defines it, and
`scripts/visual-test.sh` mirrors it as a shell default) — not the dev
server's 4321, so `astro dev` and a test run can coexist.

Astro records a running preview in `.astro/preview.json` and refuses to start a second
one, and Astro keys that refusal on **the process it recorded, not the port**: a preview on
*any* port blocks a run that needs 4322. Worse, it refuses by exiting 0 without binding
anything, so without a guard Playwright sees a `webServer` command that succeeded and can
only report the 180s timeout that follows. `scripts/visual-test.sh` therefore checks up
front and fails immediately with the real reason.

**The guard runs in `scripts/visual-test.sh` only** — `npm run test:visual:baseline` and
`bash scripts/visual-test.sh local`. Every command that calls Playwright directly
(`npm test`, `npm run test:visual`, `test:seo`, `test:console`, `test:links`,
`test:analytics`) shares the same `webServer` config but not the guard, and so surfaces
this condition as an unexplained 180s timeout on port 4322. The fix below is the same
either way; on those commands you have to reach it yourself. Note the trigger is a live
`astro preview` specifically — `astro dev` writes no preview record and never causes this.

Fix it with:

```bash
npx astro preview stop
```

If something other than an Astro preview holds the port:

```bash
lsof -nP -iTCP:4322 -sTCP:LISTEN
```

A record whose port has no listener is stale — the script deletes it and continues,
whatever port it names. That covers the container-PID records older Docker runs left
behind; current Docker runs mount their own `.astro`, so they no longer touch the host's.

Previews that the test suite starts exit with the run: both the script and
`playwright.config.ts` set `ASTRO_PREVIEW_BACKGROUND=0`, which turns off Astro's agent
detection (it otherwise detaches the preview inside an agent session, and the survivor
blocks every later run). Any value works — only an *unset* variable detaches.

### Different rendering on Mac vs Linux
`snapshotPathTemplate` removes the OS suffix, so the repo's baselines *resolve* on any platform — but macOS and Ubuntu rasterize text differently, far beyond the 100-pixel `PAGE_MAX_DIFF_PIXELS` limit; expect the pixel-diff failures that [Baseline Management](#baseline-management) describes. Regenerate baselines with `npm run test:visual:baseline:docker` rather than raising the tolerance — a looser tolerance would also mask real regressions.

## File Structure

```
tests/
├── visual/
│   ├── README.md (this file)
│   ├── visual-regression.spec.ts (test definitions)
│   └── visual-regression.spec.ts-snapshots/ (the repo's baselines)
│       ├── about-desktop-visual-desktop.png       # {arg}-{project}.png (no OS suffix)
│       ├── blog-archive-desktop-visual-desktop.png
│       ├── home-page-desktop-visual-desktop.png
│       └── ... (46 snapshots: 21 screenshots × 2 projects, plus 4 desktop-only OG images)
playwright.config.ts (configuration)
scripts/visual-test.sh (helper script)
```

## Tips for Success

1. **The repo tracks the baselines** — update them with `npm run test:visual:baseline:docker` (matches CI's Ubuntu font rendering) and commit the images; `pr-visual-check.yml` gates PRs to develop against them
2. **Review diffs carefully** before accepting failures as baselines
3. **Run before pushing** to catch regressions early
4. **Test before launch** (local → production)
5. **Keep tests current** when intentionally changing design

## Resources

- [Playwright Test Docs](https://playwright.dev/docs/intro)
- [Visual Comparisons](https://playwright.dev/docs/test-snapshots)
- [Configuration Options](https://playwright.dev/docs/test-configuration)
- [Best Practices](https://playwright.dev/docs/best-practices)
