# Supply-Chain Security

The single source of truth for this project's dependency and supply-chain posture. It covers how Renovate updates dependencies, what checks run before the project trusts package code, and which pins take an update **by hand**.

Related: [Dependency Pins](./dependency-pins.md) (npm `overrides` detail) · [Maintenance Guide](./maintenance.md) (cadence checklist).

## Layers at a glance

| Layer | Mechanism | Where |
|---|---|---|
| Automated dependency updates | Renovate (npm only) | `renovate.json` |
| Install-time isolation | `npm ci --ignore-scripts`, and `ignore-scripts=true` locally | every workflow, `Dockerfile`, `scripts/visual-test.sh`, the README Quick Start, and the local `.npmrc` |
| Pre-install local audit | `npm run audit:deps` | `scripts/audit-deps.mjs` |
| CI signature verification | `npm audit signatures` | `.github/workflows/supply-chain-audit.yml` |
| Lint, format check, unit tests (the helper's suite among them), and build | `npm run lint:md`, `npm run lint`, `npm run format:check`, `npm run test:unit`, `npm run build:ci` | `.github/workflows/unit-tests.yml` |
| Transitive CVE pins | npm `overrides` | `package.json` → see [Dependency Pins](./dependency-pins.md) |
| Pinned CI/build dependencies | SHA pins (manual) | workflows + `Dockerfile` (see below) |

## Automated updates — Renovate

`renovate.json` holds the configuration. Key posture:

- **`enabledManagers: ["npm"]`** — Renovate manages **only** npm dependencies. It does **not** touch the `Dockerfile` base image or the GitHub Actions; those take manual bumps (see [Manual pins](#manual-pins-outside-renovate) below).
- **`minimumReleaseAge: "7 days"`** — a cooling-off window on all routine bumps, so a fresh release, which an attacker may have compromised, ages before it can land. Security alerts override this with `minimumReleaseAge: "0 days"`.
- **`vulnerabilityAlerts`** — security fixes open immediately, outside the schedule, with the label `security`. Renovate gets these from **GitHub's Dependabot alerts**, so they depend on the repo settings below. Security PRs only open for packages Renovate manages: direct dependencies and npm `overrides`. Alerts on unpinned transitive packages get no PR; `lockFileMaintenance` picks those up, or you pin them by hand in `overrides`.
- **`osvVulnerabilityAlerts: true`** — a second, independent vulnerability source (the OSV database). It covers **direct** dependencies only, so it does not replace Dependabot alerts for transitive packages.
- **`lockFileMaintenance`** — a weekly PR, in the same Monday window as the routine bumps (before 9am ET), that regenerates `package-lock.json` so transitive dependencies move to the newest versions their ranges allow. Because `renovate.json` sets `minimumReleaseAge`, Renovate passes npm `--before=<now − 7 days>`, so the new lockfile resolves only versions at least 7 days old. Review it with `npm run audit:deps -- --base develop` like any other Renovate PR.
- **`baseBranchPatterns: ["develop"]`** + `useBaseBranchConfig: "merge"` — PRs open against `develop` and reach `main` through the next promotion. A critical or high advisory gets a promotion right away; see [Maintenance Guide: When Something Breaks](./maintenance.md#when-something-breaks).
- **Config migrations** — Renovate opens its config migration PR against the default branch, `main`, even though `baseBranchPatterns` sends every other PR to `develop`, and `main` takes only promotion merges. `configMigration` stays at its default, `false`, so the PR opens only when someone ticks its box on the Dependency Dashboard. Leave the box unticked, and migrate `renovate.json` by hand on a feature branch to `develop`.
- Renovate groups updates by ecosystem (astro, testing, dev-tools, typescript, tailwind, markdown, build-tools, and utilities). Each group takes minor and patch updates, and the typescript group takes patches only, so major bumps and minor TypeScript bumps open as individual PRs.

Review the Renovate PRs each week and the **"Renovate Dependency Dashboard"** issue each month, as the [Maintenance Guide](./maintenance.md#weekly) schedules them.

### Required GitHub settings

Renovate's security path silently does nothing unless the repo has these settings. Check the first three in **Settings → Advanced Security**, and the fourth on the Renovate app's installation page:

| Setting | Required state | Why |
|---|---|---|
| Dependency graph | **On** | Dependabot alerts need it |
| Dependabot alerts | **On** | Renovate's `vulnerabilityAlerts` reads these. If they are off, Renovate opens no security PRs at all |
| Dependabot security updates | **Off** | Otherwise Dependabot opens its own security PRs against `main`, bypassing `develop` |
| Renovate GitHub App permissions | **Dependabot alerts: read** | Renovate cannot read the alerts without it |

Turning off alert *emails* is fine; use notification settings (**Settings → Notifications** on your account), not the repo setting.

**Verify:** in the [Mend Developer Portal](https://developer.mend.io/github/kyleskrinak/kyleskrinak.github.io), open the latest job log. `No vulnerability alerts enabled for repo` means the security path is off. From the CLI, `gh api repos/kyleskrinak/kyleskrinak.github.io/vulnerability-alerts` returns 204 when alerts are on and 404 when off.

> **Migration note:** Renovate replaced Dependabot *version updates*, and the repo no longer has `.github/dependabot.yml`. Dependabot *alerts* must stay on — they feed Renovate (see above). The Renovate GitHub App runs on this repo, and its open Dependency Dashboard issue shows the app is live.

## Install-time isolation

Every `npm ci` in the workflows, the `Dockerfile`, and `scripts/visual-test.sh` passes `--ignore-scripts`, so no package's `postinstall` or other lifecycle script runs during an install. The flag matters most in `production-deploy.yml`, whose job can assume the AWS deploy role. The README Quick Start installs with the same flag, then runs `npm run prepare` by name to install the husky hooks, since npm still runs a script that a command names. On Kyle's machine, `ignore-scripts=true` in `.npmrc` covers `npm install` and `npm ci` the same way; `.git/info/exclude` keeps that file out of git, so a fresh clone lacks it. `unit-tests.yml` runs `npm run build:ci` after its install, which shows the build needs no install script, and each workflow that needs Playwright's browsers installs them with `npx playwright install`.

## Pre-install local audit — `npm run audit:deps`

Run before merging a Renovate PR or installing a new dependency, to inspect the would-be change **without executing any package code**:

```sh
npm run audit:deps                             # audit uncommitted package.json / lockfile changes
npm run audit:deps -- --base develop           # audit a branch's commits (e.g. a Renovate PR you checked out)
npm run audit:deps -- --base HEAD~1            # audit the last commit against its parent
npm run audit:deps -- --package dayjs@1.11.21  # audit a hypothetical bump
npm run audit:deps -- --help                   # full usage
```

For Renovate PRs, check out the PR branch and run `--base develop` (or whichever branch the PR targets). The `--base` flag diffs `<ref>:package-lock.json` against the working-tree lockfile, so it captures every commit on the branch even when the working tree is clean.

What it does (`scripts/audit-deps.mjs`):

- **Lockfile diff** — default mode diffs `HEAD` vs the working tree; `--base <ref>` diffs `<ref>` vs the working tree; `--package <spec>` snapshots both files, runs `npm install <spec> --package-lock-only --ignore-scripts`, then restores them. All three paths list the packages that the change adds, removes, or bumps.
- **Publish-age check** — flags any package in the diff whose new version its publisher released in the last 7 days.
- **Dormant-revival detection** — flags a package that published nothing for >2 years and then shipped a new version. This runs for **both** version bumps and **new** packages (for a new package, the script derives the predecessor version from the npm registry time map).
- **Signature verification** — runs `npm audit signatures`.
- Emits a **GO / REVIEW / BLOCK** recommendation (exit 0 / 0 / 1). Pass `--strict` to escalate metadata unavailability and missing timestamps from REVIEW to BLOCK; use it in CI.

> Caveat: `npm audit signatures` exits 0 for packages with **no** signature — it fails only when someone has *tampered* with a signed package. It doesn't flag unsigned legacy packages. The lockfile-diff scrutiny above is the complementary layer.

## CI gates

Both run on pull requests into `develop`, on pushes to `develop`, and on `workflow_dispatch`. Admins can push to `develop` directly; the push trigger then checks the commit after it lands, so a failure flags it but doesn't block it. `main` runs neither: it takes only promotion merges, which carry the tree `develop` already checked.

- **`supply-chain-audit.yml`** — `npm ci --ignore-scripts` then `npm audit signatures`. Runs on PRs to `develop` and on all pushes to `develop`. The job retries transient registry errors (3 attempts with backoff); tamper indicators and errors the job doesn't recognize fail closed immediately. On sustained failure (a registry outage or repeated attempt timeouts), the job skips the signature step with a warning, because an outage alone isn't a supply-chain signal.
- **`unit-tests.yml`** — `npm ci --ignore-scripts`, then `npm run lint:md`, `npm run lint`, `npm run format:check`, `npm run test:unit` (every suite in `tests/unit/`, including the `audit-deps.mjs` helper's suite), and `npm run build:ci`. Runs on PRs to `develop` and on all pushes to `develop`; `pr-visual-check.yml` builds the same PRs.

## Manual pins (outside Renovate)

`enabledManagers` keeps these pins out of Renovate, so each one needs a review and bump **by hand** (see the quarterly checklist in [Maintenance Guide](./maintenance.md) and [Dependency Pins](./dependency-pins.md)):

| Pin | Current | Location |
|---|---|---|
| `actions/checkout` | `34e114876b0b11c390a56381ad16ebd13914f8d5` (v4.3.1) | every workflow with a checkout step |
| `actions/setup-node` | `49933ea5288caeca8642d1e84afbd3f7d6820020` (v4.4.0) | `.github/actions/setup-node-build/action.yml` |
| `actions/github-script` | `f28e40c7f34bde8b3046d885e986cb6290c5673b` (v7.1.0) | `linkwatch.yml` and `weightwatch.yml` |
| `actions/upload-artifact` | `ea165f8d65b6e75b540449e92b4886f43607fa02` (v4.6.2) | `pr-visual-check.yml` and `linkwatch.yml` |
| `aws-actions/configure-aws-credentials` | `7474bc4690e29a8392af63c5b98e7449536d5c3a` (v4.3.1) | `production-deploy.yml` |
| `actions/upload-pages-artifact` | `fc324d3547104276b827a68afc52ff2a11cc49c9` (v5.0.0) | `pages-stub.yml` |
| `actions/deploy-pages` | `368f82528645a54fb793d4d04e342629a3f51346` (v5.0.1) | `pages-stub.yml` |
| `node:24-alpine` base image | `sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f` | `Dockerfile` |
| npm transitive overrides | various | `package.json` → [Dependency Pins](./dependency-pins.md) |

**Why a SHA, not a tag:** a maintainer can move a tag (e.g. `@v4`) to new code without notice. A SHA pin can't change, so the action or image that runs is exactly the one someone reviewed.

**Bumping a SHA pin:** resolve the new tag to its commit SHA (e.g. `git ls-remote https://github.com/actions/checkout v4`), update the pin, keep the version comment beside the pin in sync, and confirm CI passes. The same approach applies to `actions/setup-node`, whose pin sits in `.github/actions/setup-node-build/action.yml`. For the Docker base image, pull the tag and record its `sha256` digest.
