# GitFlow Workflow

This document defines the branching strategy and PR workflow for the kyleskrinak.github.io project. [CLAUDE.md's Git Workflow](../../CLAUDE.md#git-workflow) holds the rules that Claude sessions follow; this document writes out the commands for a person, the reasons, and examples.

## Branch Structure

- **`develop`**: Integration branch. Every change reaches it through a PR from a feature branch, and each PR runs the checks.
- **`main`**: Production. Receives only promotion PRs from `develop`. Deploys to kyle.skrinak.com via AWS S3 + CloudFront.
- **Feature branches**: Branch off `develop` for every change and open a PR to `develop`. Delete the branch, local and origin, once its PR merges.

## Key Rules

1. **Every change goes through a PR to `develop`**: Work on a feature branch off `develop`, push it, and open a PR to `develop`. `develop` requires three checks to pass: `Run unit tests`, `Verify npm package signatures`, and `Visual regression test`, which covers the build, config validation, and the visual and SEO tests.
2. **No direct pushes to `develop`**: The post-promotion sync is the only direct push. It fast-forwards `develop` to `main`'s promotion merge, which adds no code.
3. **`main` is production**: Requires a PR; promotion PRs come from `develop`. The PR runs no checks, because each PR into `develop` already ran them on the same code.
4. **Flow is linear**: feature branch → `develop` → `main`.
5. **Never commit directly to `main`**: Every change, even a production fix, reaches `main` through a PR to `develop` and then a promotion PR.

## Before You Begin

Docker must be running, because the pre-push hook builds the site in Docker. Then check for a pending sync:

```bash
git fetch origin
git log --oneline origin/develop..origin/main   # any output means a sync is pending
```

If the second command prints a commit, run [Sync Branches After a Promotion](#sync-branches-after-a-promotion) first.

## Standard Workflow

```mermaid
flowchart LR
  S0["fetch; run the sync if one is pending"] --> S1["feature branch off develop"]
  S1 --> E{"what changes?"}
  E -- config --> A1["config/registry.mjs, config:generate, config:validate, workflows, one commit"]
  E -- upstream file --> A2["additions only, or a SITE-OVERRIDE comment and an UPSTREAM.md row"]
  E -- anything else --> A3["edit"]
  A1 --> S2["gates: build, check:links, test:visual:docker"]
  A2 --> S2
  A3 --> S2
  S2 --> S3["commit; pre-commit hook: image conventions"]
  S3 --> R1["local review of the branch"]
  R1 --> S4["push; pre-push hook: Docker build test"]
  S4 --> S5["PR to develop; required checks: Run unit tests, Verify npm package signatures, Visual regression test"]
  S5 --> S6["merge once the checks pass; delete the branch, local and origin"]
  S6 --> R2["local review of develop against main"]
  R2 --> S7["promotion PR, develop to main; closing keywords go here"]
  S7 --> S8["Create a merge commit"]
  S8 --> S9["production-deploy: build, PDF releases, S3 sync, CloudFront invalidation"]
  S9 --> S10["sync: develop fast-forwards to main"]
```

Every change follows these steps:

```bash
# 1. Start from an up-to-date develop
git fetch origin
git checkout develop && git pull --ff-only origin develop

# 2. Create a feature branch
git checkout -b feature/sitemap-noindex

# 3. Make changes, run the gates, and commit
# ... edit files ...
npm run build && npm run check:links && npm run test:visual:docker
git add -A
git commit -m "feat(sitemap): exclude noindex pages from sitemap"

# 4. Push the branch and open a PR to develop; the PR runs the checks
git push -u origin HEAD
gh pr create --base develop --title "feat(sitemap): exclude noindex pages from sitemap"

# 5. After the PR merges, update develop and delete the branch, local and origin
git checkout develop && git pull --ff-only origin develop
git branch -d feature/sitemap-noindex
git push origin --delete feature/sitemap-noindex

# 6. When develop holds what you want to ship, open a promotion PR: develop → main
gh pr create --base main --head develop --title "Promote develop to main: sitemap noindex"
```

**The edit step** follows two rules in CLAUDE.md:
- A config change starts in `config/registry.mjs`, then runs `npm run config:generate && npm run config:validate`, and updates the affected workflows in the same commit ([Configuration](../../CLAUDE.md#configuration)).
- A file that also exists in upstream AstroPaper takes additions only. Replacing an upstream mechanism needs Kyle's approval, a `SITE-OVERRIDE` comment, and an UPSTREAM.md row ([Upstream Theme](../../CLAUDE.md#upstream-theme-astropaper)).

The gates in step 3 come from [CLAUDE.md's Verification Protocol](../../CLAUDE.md#verification-protocol), which also says when a docs-only change may skip some of them.

**Naming convention**: Use `feature/`, `fix/`, `chore/`, or `docs/` prefixes.

**Anti-patterns (never)**:
- ❌ Direct commits to `main`
- ❌ Pushing directly to `main`
- ❌ Pushing directly to `develop`, except for the post-promotion sync
- ❌ Merging to `main` without a PR
- ❌ Merging a PR into `develop` before its checks pass

**Why**: Each PR into `develop` runs the checks, so a promotion PR carries to `main` only code that passed them, and `main` needs no checks of its own.

## Open the Promotion PR

Once `develop` holds what you want to ship, open a PR with base `main` and head `develop` (step 6 above).

- The promotion PR runs no checks: each PR into `develop` already ran `pr-visual-check.yml`, `unit-tests.yml`, and `supply-chain-audit.yml` on the same code.
- The merge commit copies the PR's title and body into `main`'s history (see [Release Record](#release-record)), so finish the body before you merge.
- Put closing keywords (`Closes #N`) in the promotion PR, not in the PRs to `develop`. GitHub closes an issue only when the PR that names it merges into the default branch, `main`.
- Run the local review before you open the promotion PR, as before every PR; the Copilot review loop pushes fixes, so it runs only on PRs to `develop`, and Kyle opens any Copilot finding on a promotion PR as a new issue.

## Merge the Promotion PR

Merge with **Create a merge commit**, the only merge method the repo allows (see [Repository Settings](#repository-settings)). A squash or rebase merge would take `develop` out of `main`'s history, and the fast-forward sync would then fail.

The merge starts `production-deploy.yml`, which builds the site with `npm run build:ci`, refreshes the PDF releases, syncs S3, and invalidates CloudFront. When the merge changes `.github/pages-stub/` or `pages-stub.yml` itself, it also starts `pages-stub.yml`. The [Deployment Guide](./deployment.md) covers both.

## Sync Branches After a Promotion

Every promotion merge commit leaves `develop` one commit behind `main`, so a sync is pending after each promotion. Claude runs it automatically when it is on `develop` ([CLAUDE.md's Git Workflow](../../CLAUDE.md#git-workflow)). To run it by hand (Docker must be running; the push runs the push hooks):

```bash
git fetch origin
git checkout develop
git pull --ff-only origin develop
git merge --ff-only origin/main
git push origin develop
git fetch origin main:main
git rev-parse develop origin/develop main origin/main
```

All four SHAs must match. Any failure, including an `--ff-only` divergence, stops the sync for a person to resolve.

## Delete Merged Branches

Delete each feature branch, local and origin, as soon as its PR merges (step 5 above). Check first that the PR reports merged:

```bash
gh pr view <number> --json state --jq .state   # MERGED
git checkout develop && git pull --ff-only origin develop
git branch -d feature/your-feature-name
git push origin --delete feature/your-feature-name
```

`-d` checks the branch against its upstream, not against `develop`, so it deletes any branch you pushed, whether its PR merged or not; the `gh pr view` check is the test that counts. Deleting the branch leaves its commits in place: the merge commit that took the PR keeps them.

Never delete `develop` or `main`; branch protection blocks it on origin.

## Environment Variables

[`config/registry.mjs`](../../config/registry.mjs) defines every build variable, and [Environment Configuration](./environment-configuration.md), which `npm run config:generate` writes, shows where each one applies. A local build needs no `.env`: both values in `.env.example` are optional and blank.

The [Deployment Guide](./deployment.md#github-repository-configuration) lists each repo variable and secret the workflows read. `production-deploy.yml` passes the `CLOUDFLARE_TOKEN_PROD` secret to the build as `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`.

## Repository Settings

These settings hold the workflow above in place. Each entry says how to recreate it. The [Deployment Guide](./deployment.md) holds the AWS resources, repo variables, and secrets, and [Supply-Chain Security](./supply-chain.md#required-github-settings) holds the security settings.

### Merge button

- **Merge methods**: merge commits only. Squash and rebase merges stay off, because either one breaks the post-promotion sync.
  - Recreate: Settings → General → Pull Requests: check **Allow merge commits**, and uncheck **Allow squash merging** and **Allow rebase merging**.
- **Merge commit message**: the PR's title and body, so each promotion's merge commit carries the release record.
  - Recreate: under **Allow merge commits**, set the default message to **Pull request title and description**.

### Branch protection

Classic branch protection rules; the repo has no rulesets.

- **`develop`**:
  - Requires the `Run unit tests`, `Verify npm package signatures`, and `Visual regression test` checks, with the branch up to date before merge.
  - Requires no pull request and no review.
  - Exempts admins, so the post-promotion sync can push directly.
  - Blocks force pushes and deletion.
  - When a job in the required list gets a new name, or its workflow goes away, the rule blocks every PR to `develop` until someone updates the list.
  - Recreate: Settings → Branches → Add classic branch protection rule for `develop`. Check **Require status checks to pass before merging** and **Require branches to be up to date before merging**, and add the three checks. Leave **Do not allow bypassing the above settings**, **Allow force pushes**, and **Allow deletions** unchecked.
- **`main`**:
  - Requires a pull request, with no approvals and no status checks: the PRs into `develop` already ran the checks.
  - Applies the rules to admins.
  - Blocks force pushes and deletion.
  - Recreate: Settings → Branches → Add classic branch protection rule for `main`. Check **Require a pull request before merging**, leave **Require approvals** unchecked, and check **Do not allow bypassing the above settings**. Leave **Allow force pushes** and **Allow deletions** unchecked.

### Actions

- **Workflow permissions**: read repository contents and packages. Each workflow sets its own `permissions:` block.
- **Allow GitHub Actions to create and approve pull requests**: off. No workflow opens a pull request.
  - Recreate: Settings → Actions → General → Workflow permissions: select **Read repository contents and packages permissions**, and leave **Allow GitHub Actions to create and approve pull requests** unchecked.

### Environments

- **`production`** (`production-deploy.yml`) and **`github-pages`** (`pages-stub.yml`) each accept deploys from `main` only, so a manual dispatch from any other branch fails.
  - Recreate: Settings → Environments → the environment → Deployment branches and tags → **Selected branches and tags**, and add the rule `main`.
- **`copilot`**: GitHub's Copilot coding agent reads its secrets and variables from this environment. It holds none, no workflow here deploys to it, and it has no branch rule.
  - Recreate: nothing to recreate while it stays empty.

### Pages

- **Source**: GitHub Actions. `pages-stub.yml` publishes the redirect stub in `.github/pages-stub/` to kyleskrinak.github.io, which sends visitors to kyle.skrinak.com.
  - Recreate: Settings → Pages → Build and deployment → Source: **GitHub Actions**, then run `pages-stub.yml` from `main` (Actions → Pages redirect stub → Run workflow).

## Rollback Strategy

### If a Feature on Develop Breaks

1. Identify the problematic commit(s).
2. Create a fix branch off `develop`:
   ```bash
   git checkout -b fix/revert-broken-feature develop
   ```
3. Revert the commit:
   ```bash
   git revert <commit-hash>
   git push -u origin fix/revert-broken-feature
   ```
4. Open a PR to `develop` and merge it once the checks pass. The fix reaches `main` in the next promotion PR.

### If Production Breaks

`main` takes only promotion PRs, so a production fix or rollback goes through `develop` and then straight to a promotion:

1. Create a fix branch off `develop`, then fix the issue or revert the promotion that broke production:
   ```bash
   git checkout -b fix/production-fix develop
   # Fix the issue, or roll back a whole promotion:
   git revert -m 1 <promotion-merge-commit>
   git push -u origin fix/production-fix
   ```
2. Open a PR to `develop`, and merge it once the checks pass.
3. Open a promotion PR from `develop` to `main` right away, and merge it with **Create a merge commit**. The production deploy runs on that merge.
4. Sync `develop` afterward (see [Sync Branches After a Promotion](#sync-branches-after-a-promotion)).

`git log --first-parent origin/main` lists the promotion merge commits, newest first, and each one is a rollback point. Further back, the same log also holds squash and direct commits from before the repo allowed merge commits only.

To bring back the changes a revert removed, revert the revert commit (`git revert <revert-commit>`) on a branch off `develop`: the original commits already sit in `develop`'s history, so merging them again brings nothing back.

## Release Record

Git holds the release record. The repo keeps no version tags, no semver, and no CHANGELOG entries.

- **One release** is one promotion merge commit on `main`. `git log --first-parent origin/main` lists them all.
- **What shipped**: the merge commit carries the promotion PR's title and body. The body enters `main`'s public history at merge; a later edit changes the PR page but not the commit.
- **What shipped since a given promotion**, for a blog post, for example: `git log --first-parent <promotion-merge-commit>..origin/main`.
- **[CHANGELOG.md](../../CHANGELOG.md)** holds the Jekyll → Astro migration history and AstroPaper's history through the fork base. It takes no new entries.
- **`package.json` `version`** stays at 5.5.1: the stack page reads it as the AstroPaper fork-base version.

## Conventional Commits

Use [Conventional Commits](https://www.conventionalcommits.org/) for clear history:

```
<type>(<scope>): <subject>

<body>

<footer>
```

**Types**: `feat`, `fix`, `chore`, `docs`, `style`, `refactor`, `perf`, `test`, `ci`

**Examples**:
- `feat(analytics): add Cloudflare beacon with DNT gate`
- `fix(build): correct pagefind output path`
- `docs(gitflow): describe the promotion merge`

**Scope**: Optional; use feature or component name (e.g., `analytics`, `build`, `search`).

## Questions & Troubleshooting

### Q: Can I commit directly to `develop` or `main`?

A: **`develop`**: No. Every change reaches `develop` through a PR from a feature branch, so the checks run on it. The post-promotion sync is the only direct push, and it adds no code.

**`main`**: No. `main` takes only promotion PRs from `develop`, even for a production fix.

### Q: What if I need an urgent production fix?

A: Follow [If Production Breaks](#if-production-breaks): a fix branch off `develop`, a PR to `develop`, an immediate promotion PR, and the sync.

### Q: Can I rebase instead of merge?

A: Rebase a feature branch before its PR if you like. The PR itself merges with a merge commit, the only method the repo allows.

### Q: What if develop and main diverge unexpectedly?

A: The post-promotion sync stops with an `--ff-only` failure, which happens when `develop` gains commits after the promotion merge. Compare the two sides, then resolve the divergence by hand; [CLAUDE.md's Git Workflow](../../CLAUDE.md#git-workflow) treats it as a blocker:

```bash
git fetch origin
git log --oneline origin/develop..origin/main   # commits on main that develop lacks
git log --oneline origin/main..origin/develop   # commits on develop that main lacks
```
