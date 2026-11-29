# GitFlow Workflow

This document defines the branching strategy and PR workflow for the kyleskrinak.github.io project.

## Branch Structure

- **`develop`**: Integration branch. Every change reaches it through a PR from a feature branch, and each PR runs the checks.
- **`main`**: Production-ready code, always stable. Receives only validated releases from `develop` via PR. Deploys to kyle.skrinak.com via AWS S3 + CloudFront.
- **Feature branches**: Branch off `develop` for every change and open a PR to `develop`. Delete the branch, local and origin, once its PR merges.

## Key Rules

1. **Every change goes through a PR to `develop`**: Work on a feature branch off `develop`, push it, and open a PR to `develop`, which runs the build, config-validate, visual-regression, unit, and signature checks. [CLAUDE.md's Git Workflow](../../CLAUDE.md#git-workflow) holds the rules that sessions follow.
2. **No direct pushes to `develop`**: The post-promotion sync is the only direct push. It fast-forwards `develop` to `main`'s promotion merge, which adds no code.
3. **`main` is production**: Requires PR from `develop`. The PR runs no checks, because each PR into `develop` already ran them on the same code.
4. **Flow is linear**: `develop` → `main` (PR + release)
5. **Never commit directly to `main`**: Every change reaches `main` through a PR to `develop` and then a promotion PR, production fixes included.

## Standard Workflow

Every change follows these steps:

```bash
# 1. Start from an up-to-date develop
git fetch origin
git checkout develop && git pull --ff-only origin develop

# 2. Create a feature branch
git checkout -b feature/sitemap-noindex

# 3. Make changes and commit
# ... edit files ...
git add -A
git commit -m "feat(sitemap): exclude noindex pages from sitemap"

# 4. Push the branch and open a PR to develop; the PR runs the checks
git push -u origin HEAD
gh pr create --base develop --title "feat(sitemap): exclude noindex pages from sitemap"

# 5. After the PR merges, update develop and delete the branch, local and origin
git checkout develop && git pull --ff-only origin develop
git branch -d feature/sitemap-noindex
git push origin --delete feature/sitemap-noindex

# 6. When ready to release, open a promotion PR: develop → main
gh pr create --base main --head develop --title "Release: description"
```

**Naming convention**: Use `feature/`, `fix/`, `chore/`, or `docs/` prefixes.

**Anti-patterns (never)**:
- ❌ Direct commits to `main`
- ❌ Pushing directly to `main`
- ❌ Pushing directly to `develop`, except for the post-promotion sync
- ❌ Merging to `main` without a PR
- ❌ Merging a PR into `develop` before its checks pass

**Why**: Each PR into `develop` runs the checks, so a promotion PR carries only checked code to `main`, and `main` needs no checks of its own.

## Before You Begin: Prerequisite State

Before starting new feature work, if no release or hotfix is in progress, verify that `develop` and `main` aren't already diverged in a way that would block a clean release (and no pending PRs are blocking release).

```bash
# Check branch alignment
git fetch origin
echo "main:" && git rev-parse origin/main
echo "develop:" && git rev-parse origin/develop
```

If `develop` is behind `main`, a sync is pending: run the sequence in [Sync Branches After Release](#sync-branches-after-release).

## Open PR: Develop → Main (Release PR)

Once `develop` is ready to ship:

- **Base**: `main`
- **Head**: `develop`
- **Title**: e.g., `Release: v1.2.0 — Add Cloudflare analytics`

The promotion PR runs no checks: each PR into `develop` already ran `pr-visual-check.yml`, `unit-tests.yml`, and `supply-chain-audit.yml` on the same code.

**PR Checklist (stricter for releases):**

- [ ] CI checks passed on each PR into `develop` (build, config-validate, visual regression, unit tests, and signatures).
- [ ] Changelog updated with all changes since last release.
- [ ] Version number decided (semantic versioning: MAJOR.MINOR.PATCH).
- [ ] Release notes prepared (copy from Changelog).
- [ ] No breaking changes, or breaking changes documented.
- [ ] Rollback plan documented if needed.

**Approval:** Requires strict approval; must be confident in the release.

## Merge to Main & Tag Release

Once approved, merge via GitHub UI with **Create a merge commit** (squash or rebase breaks the fast-forward sync). Then tag:

```bash
git checkout main
git pull origin main

# Tag the release
git tag -a vX.Y.Z -m "Release: description"
git push origin vX.Y.Z
```

**Production deployment triggers automatically**: AWS production workflow runs `npm run build:ci` and publishes to S3 + CloudFront.

## Sync Branches After Release

Every promotion merge commit leaves `develop` one commit behind `main`, so a sync is pending after each release. Claude runs it automatically when it is on `develop` (CLAUDE.md, Git Workflow). To run it by hand (Docker must be running; the push runs the push hooks):

```bash
git fetch origin
git checkout develop
git pull --ff-only origin develop
git merge --ff-only origin/main
git push origin develop
git fetch origin main:main
git rev-parse develop origin/develop main origin/main
```

Any failure, including an `--ff-only` divergence, stops the sync for a person to resolve.

## Branch Cleanup & Maintenance

After features are merged and releases are promoted, old branches accumulate on the remote. Regular cleanup keeps the repository clean and reduces confusion about which branches are active.

### When to Clean Up

- After a feature branch is merged to `develop` (immediate cleanup recommended)
- After a release is merged to `main` and tagged
- During milestone completion or monthly maintenance
- When branches clutter the branch list for new contributors

### Identifying Merged Branches

List branches that have been merged to `develop`:

```bash
git branch --merged develop
```

List branches merged to `main`:

```bash
git branch --merged main
```

**Safe to delete**: Any branch listed that is not the current branch and is not `develop` or `main`.

### Safe Deletion Process

Branches tied to merged PRs are safe to delete. Always delete both locally and on `origin`:

```bash
# Delete locally
git branch -d feature/your-feature-name

# Delete on remote (origin)
git push origin --delete feature/your-feature-name
```

**Notes:**
- Use `-d` (lowercase) to refuse deletion if the branch hasn't been fully merged. Use `-D` (uppercase) only if you're certain the branch should be discarded.
- Deleting the remote branch does not affect the commit history; the commits remain in the merge commit of the branch that integrated it.

### Common Cleanup Scenarios

**Cleanup after merge to develop:**

```bash
# After PR is merged
git checkout develop
git pull origin develop
git branch -d feature/your-feature-name
git push origin --delete feature/your-feature-name
```

**Cleanup old feature branches in bulk:**

```bash
# Show merged branches (safe to delete)
git branch -r --merged develop | grep -v main | grep -v develop

# Bulk delete (use carefully!)
git branch -r --merged develop | grep -v main | grep -v develop | \
  sed 's|origin/||' | xargs -I {} git push origin --delete {}
```

**Cleanup local branches only:**

```bash
# Delete local branches that have been merged to develop
git branch --merged develop | grep -v develop | xargs -I {} git branch -d {}
```

### Branches to Never Delete

- ✅ `main` (production)
- ✅ `develop` (active integration)

### Cleanup Frequency

- **After every release**: Delete feature branches that were promoted.
- **Monthly**: Run `git branch --merged develop` to identify and remove stale branches.
- **Before major milestones**: Clean up to reduce noise for new contributors.

## Environment Variables

### Local Development

Use `.env` file (not committed; see `.env.example`):

```bash
PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN=cfb_xxxxx
```

### Production CI (AWS Pipeline)

Set in AWS Systems Manager Parameter Store or AWS Secrets Manager:
- Variable name: `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`
- Value: (Cloudflare production token)

**Note**: Features gate on the presence of `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`. Without a token, the feature doesn't load.

## Branch Protection Rules

Enforce via GitHub:

### `develop`
- Require the `Run unit tests`, `Verify npm package signatures`, and `Visual regression test` checks, with the branch up to date before merge.
- Exempt admins, so the post-promotion sync can push directly.
- Block force pushes and deletion.

### `main`
- Require a pull request, with no approvals and no status checks: the PRs into `develop` already ran the checks.
- Apply the rules to admins.
- Block force pushes and deletion.

To configure: Repository → Settings → Branches → edit the rule for each branch.

## Rollback Strategy

### If a Feature on Develop is Broken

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
4. Open a PR to `develop`, merge, validate, then propagate the fix to `main` in the next release PR.

### If Production is Broken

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
4. Sync `develop` afterward (see [Sync Branches After Release](#sync-branches-after-release)).

### Quick Feature Toggle (No Code Change)

For features gated on env vars (e.g., Cloudflare analytics):

1. Remove or blank the token in AWS/GitHub Secrets.
2. Redeploy the existing build; feature is disabled instantly.
3. No rollback commit needed; revert the secret to re-enable.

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
- `docs(gitflow): add release procedure`

**Scope**: Optional; use feature or component name (e.g., `analytics`, `build`, `search`).

## Changelog Management

### `CHANGELOG.md`

Maintained manually in this project. Commit messages follow conventional format for clarity, but CHANGELOG entries are written by hand.

**Format**: Keep one entry per release, dated, with sections for Features, Fixes, Docs, etc.

**Example**:

```markdown
## [1.2.0] - 2026-01-24

### Added
- Cloudflare Web Analytics integration (production-only beacon).
- GitFlow documentation and PR templates.

### Fixed
- Pagefind output directory path in build script.

### Changed
- Preview deploys are now de-indexed (robots.txt, noindex meta tag).
```

Update before tagging a release.

## Release Checklist

Before merging `develop` → `main`:

- [ ] CI checks passed on each PR into `develop` (build, config-validate, visual regression, unit tests, and signatures).
- [ ] All feature branches intended for this release are merged to `develop`.
- [ ] Changelog.md updated with version, date, features, fixes, breaking changes.
- [ ] Semantic version assigned (MAJOR.MINOR.PATCH).
- [ ] No open blocking issues or PRs.
- [ ] Rollback plan documented (if complex feature).
- [ ] Feature toggles (env vars) reviewed; production values set in AWS.

Once complete, merge `develop` → `main`, tag, and deploy.

## Questions & Troubleshooting

### Q: Can I commit directly to `develop` or `main`?

A: **`develop`**: No. Every change reaches `develop` through a PR from a feature branch, so the checks run on it. The post-promotion sync is the only direct push, and it adds no code.

**`main`**: No. `main` takes only promotion PRs from `develop`, production fixes included.

### Q: What if I need an urgent production fix?

A: Follow [If Production is Broken](#if-production-is-broken): a fix branch off `develop`, a PR to `develop`, then an immediate promotion PR and the sync.

### Q: Can I rebase instead of merge?

A: We use merge commits (`--no-ff`) to preserve history. Rebase can work for feature branches before merging, but the final PR merge should use a merge commit.

### Q: How do I clean up old feature branches?

A: See [Branch Cleanup & Maintenance](#branch-cleanup--maintenance) for detailed guidance on identifying merged branches, safe deletion, and bulk cleanup strategies. Quick reference:

```bash
git branch -d feature/your-feature-name
git push origin --delete feature/your-feature-name
```

### Q: What if develop and main diverge unexpectedly?

A: The post-promotion sync stops with an `--ff-only` failure, which happens when `develop` gains commits after the promotion merge. Compare the two sides, then resolve the divergence by hand; [CLAUDE.md's Git Workflow](../../CLAUDE.md#git-workflow) treats it as a blocker:

```bash
git fetch origin
git log --oneline origin/develop..origin/main   # commits on main that develop lacks
git log --oneline origin/main..origin/develop   # commits on develop that main lacks
```
