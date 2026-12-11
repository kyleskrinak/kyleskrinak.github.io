# Kyle Skrinak's Blog

A modern, fast, and accessible blog that runs on Astro. It moved from Jekyll for better performance and features.

![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)
![Astro](https://img.shields.io/badge/Astro-purple?style=for-the-badge&logo=astro&logoColor=white)
![TailwindCSS](https://img.shields.io/badge/Tailwind-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white)

**Live Site**:

- 🚀 [Production](https://kyle.skrinak.com/) - Main blog

## ✨ Features

- ⚡ **Fast by default** - Static HTML, no server runtime
- 🎨 **Responsive** - Works on all devices
- 🌙 **Dark mode** - Light and dark theme toggle
- 🔍 **Full-text search** - through Pagefind
- ♿ **Accessible** - Lighthouse audits in light and dark themes
- 📱 **Mobile-first** - Perfect on phones, tablets, and desktops
- 📊 **SEO-friendly** - Sitemaps, RSS feeds, and canonical URLs
- 🎯 **TypeScript** - Type-safe markdown and configuration

## 📚 Documentation

The `/docs` directory holds all project documentation. Start here:

**👀 [Documentation Hub](./docs/index.md)** - Navigation and overview

### By Role:

| Role                         | Start Here                                                             |
| ---------------------------- | ---------------------------------------------------------------------- |
| 👨‍💻 **Developer**             | [Getting Started](./docs/getting-started/)                             |
| 🚀 **DevOps**                | [Operations & Deployment](./docs/operations/)                          |
| 📖 **Understanding Project** | [Migration History](./CHANGELOG.md) - Jekyll → Astro migration summary |
| 🧪 **QA/Testing**            | [Testing Guide](./docs/testing/)                                       |

### Quick Links:

- [Local Setup](./docs/getting-started/) - Run locally in 5 minutes
- [Deployment Guide](./docs/operations/deployment.md) - How to deploy
- [Supply-Chain Security](./docs/operations/supply-chain.md) - Dependency hardening, audit tooling, and pin policy
- [Special Features](./docs/features/special-implementations.md) - Custom implementations
- [Resume Source and Data Flow](./docs/features/resume-source.md) - Which resume frontmatter field populates which output
- [Resume Variants](./docs/features/resume-variants.md) - Tailor a one-page resume PDF for a specific job role
- [Migration History](./CHANGELOG.md) - Jekyll → Astro migration summary

## 🚀 Quick Start

```bash
# Install dependencies without running package install scripts
npm ci --ignore-scripts

# Install the git hooks (husky)
npm run prepare

# Start development server
npm run dev
# Visit http://localhost:4321

# Build for production
npm run build

# Preview production build
npm run preview
```

## 🛠️ Common Commands

```bash
npm run dev              # Start development server
npm run build            # Build production site
npm run preview          # Preview production build
npm run lint             # Check code quality
npm run format           # Auto-format code
npm run check:links      # Two-tier link checking (htmltest + Playwright)
npm run check:live-weight # Nightly live page-weight check against production (see weightwatch.yml)
npm run test:console     # Check for console errors
npm run test:visual:docker # Visual regression testing (Docker, matches CI)

# Configuration management
npm run config:generate  # Generate configuration docs
npm run config:validate  # Validate config consistency
npm run config:inspect   # Debug configuration values
```

## 🧪 Testing & Quality Assurance

**PR Checks** (run on PRs to develop):

- **Visual Regression Testing** - Playwright compares screenshots with the baselines in the repo; `npm run test:visual:baseline:docker` updates the baselines by hand

**Scheduled Checks** (nightly):

- **Link Validation** - Two-tier verification (htmltest + browser) that filters false positives
- **Page Weight** - Production's page weight against a 512 KiB budget, plus an outage issue when the home page doesn't load (`weightwatch.yml`)

**Test Suites** (you or CI run them):

- **Console Error Detection** - Scans for JavaScript errors on key pages
- **SEO Validation** - Meta tags verification, sitemap accuracy, and canonical URL checks
- **Analytics Privacy** - DNT/GPC compliance

See `/docs/testing/` for detailed guides.

## 🔒 Security & Supply Chain

Layered dependency hardening to limit exposure from malicious packages, including legitimate ones that an attacker takes over:

- **Renovate** (npm only) with a 7-day cooling-off on routine bumps and weekly lockfile maintenance; security PRs skip the cooling-off, and a critical or high advisory gets a promotion right away (Renovate reads the repo's Dependabot alerts, which must stay on, and OSV as a second source for direct dependencies)
- **`npm ci --ignore-scripts`** in every workflow, the `Dockerfile`, the Docker visual tests, and the Quick Start — no package lifecycle scripts run on install. On Kyle's machine, `ignore-scripts=true` in an untracked `.npmrc` covers `npm install` too
- **`npm run audit:deps`** — local pre-install audit: lockfile diff, publish-age, dormant-revival detection, and signature verification with a GO / REVIEW / BLOCK verdict
- **CI gates** — `npm audit signatures`, markdown and code lint, the format check, the unit tests, and the build run on PRs to develop and on pushes to develop
- **SHA pins** on the Docker base image and every GitHub Action; npm `overrides` pin vulnerable transitive packages to the versions with the fix

Full detail: **[Supply-Chain Security](./docs/operations/supply-chain.md)** · [Dependency Pins](./docs/operations/dependency-pins.md).

## 📊 Project Structure

```
/
├── design/                  # 🎨 Graphic source files (the build leaves them out)
├── config/                  # Config registry (config/registry.mjs)
├── docs/                    # 📚 All documentation (see docs/index.md)
├── src/
│   ├── content/
│   │   ├── posts/          # Blog posts (markdown/MDX)
│   │   └── pages/          # Static pages
│   ├── components/         # Reusable components
│   ├── layouts/            # Page layouts
│   ├── pages/              # Dynamic routes
│   └── styles/             # Global styles
├── public/
│   ├── favicon.ico         # Favicon variants
│   └── apple-touch-icon.png
├── tests/                  # Test suites
└── package.json
```

## 💻 Tech Stack

| Layer          | Technology                                                      |
| -------------- | --------------------------------------------------------------- |
| **Framework**  | [Astro](https://astro.build/)                                   |
| **Styling**    | [TailwindCSS](https://tailwindcss.com/)                         |
| **Language**   | [TypeScript](https://www.typescriptlang.org/)                   |
| **Search**     | [Pagefind](https://pagefind.app/)                               |
| **Testing**    | [Playwright](https://playwright.dev/)                           |
| **Deployment** | AWS S3/CloudFront (production) + GitHub Pages (legacy redirect) |
| **CI/CD**      | GitHub Actions                                                  |

## 📈 Performance

Current Lighthouse scores live on the [stack page](https://kyle.skrinak.com/stack/).

See [CHANGELOG.md](./CHANGELOG.md) "Jekyll → Astro Migration" section for Jekyll vs. Astro migration benchmarks.

## 🚢 Deployment

Changes flow through two long-lived branches:

1. **develop** — all new work lands here through PRs, which run the build, config-validate, visual-regression, unit, and signature checks; the unit and signature checks run again on every push
2. **main** — takes a promotion PR from develop, which runs no checks; each merge runs the production deploy to AWS S3 + CloudFront with CDN invalidation

See [Deployment Guide](./docs/operations/deployment.md) for details.

## 📋 Version History

Each promotion merge commit on `main` records a release, with the promotion PR's title and body; `git log --first-parent origin/main` lists them. [CHANGELOG.md](./CHANGELOG.md) holds the Jekyll → Astro migration history.

## 📝 License

The project carries the MIT License. See the [LICENSE](./LICENSE) file for details.

---

## 🤔 Need Help?

1. **Getting started?** → [Getting Started Guide](./docs/getting-started/)
2. **Something not working?** → [Troubleshooting](./docs/operations/troubleshooting.md)
3. **Want to understand why something works this way?** → [Migration History](./CHANGELOG.md)

**All documentation is in `/docs`** - start with [docs/index.md](./docs/index.md).

---

I built this blog using the [AstroPaper](https://github.com/satnaing/astro-paper) theme by [Sat Naing](https://satnaing.dev) and [contributors](https://github.com/satnaing/astro-paper/graphs/contributors).
