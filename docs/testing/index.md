# Testing & Quality Assurance

This section covers testing strategies, test runs, and quality validation for the project.

## Testing Types

### Visual Regression Testing
- **[Visual Regression Guide](./visual-regression.md)** - Playwright visual tests with committed baselines
- Run with: `npm run test:visual:docker` (local) or automatic on PRs to `develop` (`pr-visual-check.yml`)
- Status: ✅ **Active** (July 2026) - committed baselines, CI gate on PRs to develop
- Tests 8+ key pages across multiple viewports (mobile, tablet, and desktop) to catch unexpected visual changes

### Console Error Testing
- **Test suite**: `tests/console-errors.spec.ts`
- Run with: `npm run test:console`
- Catches missing resources, syntax errors, and 404s
- Validates key pages load without JavaScript errors

### Layout Consistency Testing
- **Test suite**: `tests/layout-consistency.spec.ts`
- Run with: `npx playwright test --project=layout`
- Validates Main.astro layout structure (#main-content.app-layout)
- Checks breadcrumb navigation and h1 presence
- Ensures post card list items render correctly
- Verifies structural parity across content-listing pages (posts, tags)

### Analytics Privacy Testing
- **Test suite**: `tests/analytics/analytics-privacy.spec.ts` - Cloudflare Analytics privacy compliance
- Validates respect for Do Not Track (DNT) signals
- Ensures Global Privacy Control (GPC) compliance
- Confirms analytics load only in production builds that have a token

### SEO & Sitemap Testing
- **Test suites**:
  - `tests/seo/seo-meta-tags.spec.ts` - Meta tags validation
  - `tests/seo/sitemap.spec.ts` - Sitemap accuracy
  - `tests/seo/h-card.spec.ts` and `tests/seo/h-entry.spec.ts` - Microformats on the home page and posts
  - `tests/seo/author-identity.spec.ts` - The bio under each post, and the author on each RSS item
- Run with: `npm run test:seo`
- Validates proper meta tags, canonical URLs, and noindex directives
- Ensures sitemap excludes noindex pages

### Link Validation Testing
- **Test suite**: `tests/link-validation.spec.ts`
- Run with: `npm run test:links` (Playwright browser verification only)
- For two-tier validation (htmltest + Playwright), use: `npm run check:links`
- See [Link Checking Guide](../link-checking.md) for details

### Performance Testing
- **Lighthouse Reports** - Performance auditing (save reports in `lighthouse-reports/`, which git ignores)
- Generate reports: Run Lighthouse against production (`kyle.skrinak.com`), not `kyleskrinak.github.io`, which serves only a redirect stub
- View historical trends in local `lighthouse-reports/` directory after running audits

## Running Tests

```bash
# Individual test suites (local development)
npm run test:visual:docker   # Visual regression
npm run test:console         # Console errors
npm run test:seo             # SEO meta tags & sitemap
npm run test:links           # Link validation
npm run test:analytics       # Analytics privacy (requires non-local PLAYWRIGHT_TEST_BASE_URL)

# Run all Playwright test suites against production
npm run test:production

# Run specific suite against production (cross-platform)
cross-env PLAYWRIGHT_TEST_BASE_URL=https://kyle.skrinak.com npm run test:seo
```

See [Testing Guide](../../tests/README.md) for detailed instructions.
