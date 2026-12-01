# Architecture Overview

## Quick Reference

For detailed architecture information, see:
- [Special Implementations](./special-implementations.md) - Custom features and design decisions
- [Build Configuration](../operations/build-configuration.md) - Build pipeline architecture
- [Deployment Guide](../operations/deployment.md) - Deployment architecture

## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Developer Workflow                      │
├─────────────────────────────────────────────────────────────┤
│  develop → main (PR-based flow)                             │
└───────────────┬─────────────────────────────────────────────┘
                │
                ▼
┌─────────────────────────────────────────────────────────────┐
│                Checks on PRs to develop (CI)                │
├─────────────────────────────────────────────────────────────┤
│  • Astro SSG build and Pagefind search indexing             │
│  • Config validation, lint, format check, and unit tests    │
│  • npm package signature audit                              │
│  • Visual regression (committed baselines) and SEO tests    │
└───────────────┬─────────────────────────────────────────────┘
                │
                ▼
┌─────────────────────────────────────────────────────────────┐
│                         Deployment                          │
├─────────────────────────────────────────────────────────────┤
│  Production (AWS S3 + CloudFront): kyle.skrinak.com         │
└─────────────────────────────────────────────────────────────┘
```

## Key Architectural Decisions

### 1. **Static Site Generation (SSG)**
- Astro compiles all pages to static HTML at build time
- The site needs no server-side rendering
- Deploy to any static host (S3, GitHub Pages, etc.)

### 2. **Content Collections with Type Safety**
- Zod schemas enforce content structure
- TypeScript ensures compile-time safety
- See `src/content.config.ts`

### 3. **Two-Tier Link Validation**
- First pass: htmltest (fast HTTP checks)
- Second pass: Playwright (real browser, bypasses bot detection)
- Minimizes false positives
- `linkwatch.yml` runs the check nightly against a fresh build of `main`, and `npm run check:links` runs it locally
- See [Link Checking Guide](../link-checking.md)

### 4. **Visual Regression Against Committed Baselines**
- No cloud service dependency (Percy, Chromatic, etc.)
- The repo holds the baselines in `tests/visual/visual-regression.spec.ts-snapshots/`
- One workflow, `pr-visual-check.yml`, runs on PRs to `develop` with `contents: read`; on failure it uploads the diffs as the `visual-diffs-pr-<n>` artifact, which the workflow's `retention-days: 30` keeps for 30 days
- See [Visual Regression Guide](../testing/visual-regression.md)

### 5. **Environment-Based Feature Gating**
- Analytics load only in a production build that sets `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`
- Respects DNT/GPC privacy signals
- Environment variables control behavior (deploy-environment gating, independent of which host serves the build)
- `npm run test:analytics` (`tests/analytics/analytics-privacy.spec.ts`) checks a deployed site that `PLAYWRIGHT_TEST_BASE_URL` names; it skips on local URLs, so CI doesn't run it

### 6. **Deployment Target**
- **Production (AWS S3 + CloudFront)**: CDN-backed, intelligent caching; the only deploy target

## Component Architecture

**Layouts**:
- `src/layouts/Layout.astro` - Base layout (head, analytics, body)
- `src/layouts/PostLayout.astro` - Blog post layout

**Pages** (Astro file-based routing):
- Static: `src/pages/index.astro`, `about.astro`, etc.
- Dynamic: `src/pages/posts/[...slug]/index.astro` (blog posts)
- Generated: `src/pages/sitemap.xml.ts`, `rss.xml.ts`

**Components**:
- Pages and layouts share them
- Astro components only (no UI framework integration)
- See `src/components/`

## Data Flow

```
Content (markdown) → Content Collections → Type-safe queries →
  → Astro components → Static HTML → Deploy
```

## See Also

- [Special Implementations](./special-implementations.md)
- [Build Configuration](../operations/build-configuration.md)
- [GitFlow Workflow](../operations/gitflow.md)
