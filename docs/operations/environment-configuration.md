# Environment Configuration Reference

> **⚠️** `npm run config:generate` writes this file from `config/registry.mjs`. Don't edit it by hand.

## Environment Variable Matrix

| Variable | local-develop | pr-visual-check | unit-tests | production-deploy |
|----------|----------|----------|----------|----------|
| `BUILD_ENV` | `production` | `production` ✓ | `production` ✓ | `production` ✓ |
| `SITE_URL` | (fallback: `https://kyle.skrinak.com/`) | `https://kyle.skrinak.com/` ✓ | `https://kyle.skrinak.com/` ✓ | `https://kyle.skrinak.com/` ✓ |
| `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN` | (omitted) | (omitted) | (omitted) | `required` ✓ |
| `PUBLIC_GOOGLE_SITE_VERIFICATION` | (omitted) | (omitted) | (omitted) | (omitted) |

✓ = Required | (fallback: ...) = the value the code's fallback logic supplies when no env var sets one

## Build Flags

Astro sets these build flags itself; workflow env vars can't change them:

| Flag | local-develop | pr-visual-check | unit-tests | production-deploy |
|------|----------|----------|----------|----------|
| `import.meta.env.PROD` | `false` | `true` | `true` | `true` |

## Astro Configuration

### base: `/`
- Location: astro.config.ts
- Reason: Site deploys to the root of kyle.skrinak.com, never to a subpath
- Impacts: All URLs, Canonical paths, Asset paths

### trailingSlash: `always`
- Location: astro.config.ts
- Reason: Consistency with Jekyll URL structure
- Impacts:
  - Canonical URLs must end with /
  - Redirects preserve trailing slash
  - Link validation expects trailing /
  - Test assertions use trailing /

## Analytics Gating

### Cloudflare
- Gating: `import.meta.env.PROD && PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`
- Location: src/components/CloudflareBeacon.astro
- Test policy: Skip on local URLs to avoid prod-build setup

**Key:** `import.meta.env.PROD` gates analytics, not the hostname.

## Google Site Verification
- Gating: `userConfig.site.googleVerification || PUBLIC_GOOGLE_SITE_VERIFICATION`
- Location: src/config.ts
- Test policy: No separate test; no workflow sets the variable

## Deployment Infrastructure

### Production (AWS S3 + CloudFront)
- Platform: AWS S3 + CloudFront
- Mechanism: OIDC authentication + AWS CLI
- Variables (GitHub repository vars):
  - `AWS_ACCOUNT_ID`: github-var (.github/workflows/production-deploy.yml reads it)
  - `AWS_DEPLOY_ROLE`: github-var (.github/workflows/production-deploy.yml reads it)
  - `AWS_REGION`: github-var (.github/workflows/production-deploy.yml reads it)
  - `AWS_S3_BUCKET`: github-var (.github/workflows/production-deploy.yml reads it)
  - `AWS_CLOUDFRONT_DISTRIBUTION_ID`: github-var (.github/workflows/production-deploy.yml reads it)

