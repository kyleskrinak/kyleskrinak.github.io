# Build & Configuration Guide

## Build Scripts Overview

This project has two distinct build commands, each serving different purposes:

### `npm run build` - Local Development Build
**Purpose**: Full local build with asset optimization
**Includes**:
- Image convention, resume, and directive lint checks
- Type checking (`astro check`)
- Astro compilation
- Pagefind search index generation
- Copy of the search index to `public/pagefind/` (`copy-pagefind.mjs`), so `npm run dev` serves search

**Command**:
```bash
npm run build
```

**Output**: Complete site in `dist/`, with the search index in `dist/pagefind/` and a copy in `public/pagefind/`, which `.gitignore` lists

### `npm run build:ci` - CI/Production Build
**Purpose**: Minimal build for CI pipelines (production deployment)
**Includes**:
- Image convention, resume, and directive lint checks
- Type checking (`astro check`)
- Astro compilation
- Pagefind search index generation
- ⚠️ **No copy to `public/`** (the deploy uploads `dist/`)

**Command**:
```bash
npm run build:ci
```

**Output**: Site in `dist/` with search index in `dist/pagefind/`

---

## Pagefind

Pagefind runs without a configuration file and writes to its default output directory, `dist/pagefind/`. The search page loads the bundle from `/pagefind/`.

Issue #443 took this setup from upstream AstroPaper. Before #443, a `pagefind.json` set `output_subdir: "_pagefind"` and the build copied the index with `cp -r`. Upstream's `copy-pagefind.mjs` replaces `cp` because, in its own comment, "cmd.exe, the shell npm/pnpm runs scripts with on Windows, has no `cp`".

---

## Debugging Build Issues

### Issue: Pagefind not found

```bash
npm run build
ls -la dist/pagefind/ public/pagefind/
```

Both directories should hold `pagefind.js` and the `index/` and `fragment/` directories.

### Issue: Search index missing in production

```bash
npm run build:ci
ls -la dist/pagefind/
```

`build:ci` writes the index to `dist/pagefind/` and doesn't copy it to `public/`. The deploy uploads `dist/` to S3, including the index.

---

## Configuration

`astro-paper.config.ts` holds the theme settings, the site URL among them, and `src/site-config.ts` holds the site-only constants. The env schema in `astro.config.ts` declares the two variables that app code reads from `astro:env/client`:

- `PUBLIC_GOOGLE_SITE_VERIFICATION`, upstream's, which `src/config.ts` reads. No workflow sets it, because a DNS TXT record verifies the domain.
- `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`, the site's, which `CloudflareBeacon.astro` reads. See [Analytics](#analytics).

A local build needs neither. [CLAUDE.md: Configuration](../../CLAUDE.md#configuration) gives the steps for a new variable.

---

## Deployment Specific

### AWS S3 + CloudFront (Production)
- Deploys from `main`
- Builds with `build:ci` (no copy step)
- The S3 sync uploads the whole `dist/` directory, including `dist/pagefind/`
- S3 serves the search assets ✅

---

## Analytics

### Cloudflare Web Analytics

The site integrates Cloudflare Web Analytics for privacy-friendly, lightweight traffic monitoring on production (kyle.skrinak.com).

**Configuration**:

- **Token**: The build reads it from `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`.
- **Loading**: The beacon loads only when `import.meta.env.PROD === true` and the token is present.
- **Privacy**: No cookies; minimal data collection.

**Setup**:

1. Create a Cloudflare Web Analytics site and copy the beacon token.
2. Store the token in the `CLOUDFLARE_TOKEN_PROD` repo secret. `production-deploy.yml` passes it to the build as `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`.
3. Build and deploy; beacon loads automatically in production.

**Validation**:

- Check Cloudflare dashboard for incoming data.
- Inspect Network tab in DevTools on production; verify `beacon.min.js` loads and sends events.

---

## Composite Actions

### setup-node-build

Centralizes the Node.js setup for the six workflows below.

**Location**: `.github/actions/setup-node-build/action.yml`

**Configuration**:
- Node.js version: the action's `node-version` setting
- npm caching: the action's `cache: "npm"` setting
- Dependency installation: each workflow runs its own `npm ci --ignore-scripts` step

**Workflows that use it**:
- `linkwatch.yml`
- `pr-visual-check.yml`
- `production-deploy.yml`
- `supply-chain-audit.yml`
- `unit-tests.yml`
- `weightwatch.yml`

**Benefits**:
- One setup step and one `node-version` setting for the six workflows above
- A Node.js update changes that setting once for all six; [Maintenance Guide: Quarterly](./maintenance.md#quarterly) lists the other places that set the version

---

## References

- [Pagefind Documentation](https://pagefind.app/)
- [Deployment Guide](./deployment.md)
- [GitFlow Documentation](./gitflow.md) - Branch workflow and PR strategy
- [astro.config.ts](../../astro.config.ts) - Astro configuration
- [copy-pagefind.mjs](../../copy-pagefind.mjs) - Copies the search index to `public/pagefind/`
