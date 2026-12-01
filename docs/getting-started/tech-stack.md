# Technology Stack

## Quick Reference

See [README.md - Tech Stack](../../README.md#-tech-stack) for the current technology overview.

## Core Technologies

| Layer | Technology | Version |
|-------|-----------|---------|
| **Framework** | [Astro](https://astro.build/) | 7.x |
| **Styling** | [TailwindCSS](https://tailwindcss.com/) | 4.x |
| **Language** | [TypeScript](https://www.typescriptlang.org/) | 6.x |
| **Search** | [Pagefind](https://pagefind.app/) | 1.x |
| **Testing** | [Playwright](https://playwright.dev/) | 1.x |
| **CI/CD** | GitHub Actions | - |
| **Deployment** | AWS S3/CloudFront (prod), GitHub Pages (legacy redirect) | - |

## Development Tools

- **Node.js**: the version that `node-version` in `.github/actions/setup-node-build/action.yml` sets
- **Package Manager**: npm
- **Linting**: ESLint with TypeScript support
- **Formatting**: Prettier with Astro plugin

## Testing Stack

- **Visual Regression**: Playwright with GitHub Actions artifacts
- **Link Validation**: htmltest + Playwright two-tier system
- **Console Errors**: Playwright browser tests
- **SEO**: Custom Playwright test suites
- **Analytics Privacy**: Playwright privacy signal validation

## Infrastructure

- **Hosting (Production)**: AWS S3 + CloudFront
- **Hosting (Legacy Redirect)**: GitHub Pages serves a noindex redirect from `kyleskrinak.github.io` to `kyle.skrinak.com`. `pages-stub.yml` publishes it from `.github/pages-stub/` when the stub or the workflow changes on main, or on a manual dispatch from main.
- **Analytics**: Cloudflare Web Analytics
- **CI/CD**: GitHub Actions workflows

## See Also

- [README.md](../../README.md)
- [Special Implementations](../features/special-implementations.md)
- [Build Configuration](../operations/build-configuration.md)
