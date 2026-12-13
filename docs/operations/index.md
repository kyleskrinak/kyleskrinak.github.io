# Operations & Deployment

This section covers deploying, maintaining, and troubleshooting the Astro blog in production.

## Development & Process

- **[GitFlow Workflow](./gitflow.md)** - Branching strategy, PR workflow, promotions, rollback, and repo settings

## Build & Configuration

- **[Build & Configuration Guide](./build-configuration.md)** - Build scripts, configuration, Pagefind setup, and debugging

## SEO

- **[SEO: Thin Content Pages Resolution](./seo-thin-content-resolution.md)** - Which pages carry `noindex`, and why

## Deployment

- **[Deployment Guide](./deployment.md)** - Complete instructions for production deployment

### Quick Deploy
```bash
# To production (AWS): once your PRs merge into develop, open the promotion PR
gh pr create --base main --head develop
```

## Maintenance & Monitoring

- **[Maintenance Guide](./maintenance.md)** - Regular health checks and monitoring
- **[Troubleshooting Guide](./troubleshooting.md)** - Solving common issues

## Security & Dependencies

- **[Supply-Chain Security](./supply-chain.md)** - Single source of truth: Renovate, pre-install audit, CI gates, and the SHA pins that Renovate doesn't manage
- **[Dependency Pins](./dependency-pins.md)** - npm `overrides` for transitive CVE advisories

## Key Information

**Production Environment**:
- URL: https://kyle.skrinak.com/
- Hosting: AWS S3 and CloudFront
- Triggers on: a push to `main`, or a manual run from `main`

---

For more details, see [Deployment Guide](./deployment.md).
