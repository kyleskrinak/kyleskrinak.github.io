# Project Context

## Key Files
- Design assets: `design/` (graphic source files; the build leaves them out)

## Forbidden Directories
DO NOT read or reference files in:
- `node_modules/`, `vendor/`, and `.git/`
- `dist/`, `build/`, and `coverage/`
- `docs/` (unless Kyle asks for them — exceptions: the resume reads that `.claude/rules/resume-source.md` names, and the change-time search in Verification Protocol step 1 with the fixes to its hits, are always in scope)
- `*.log`, `*.lock`, and package-lock.json

---

# Working Rules

The general working rules (Following Instructions, the Blocker Resolution Protocol, Communication Style, and Instruction Precedence) live in `~/.claude/CLAUDE.md`, which loads in every project. This file adds the repo's own rules.

**Standing exception to the approval gates:** the post-promotion sync (Git Workflow) runs automatically, without a request, whenever a sync is pending and the current branch is `develop`.

---

## Development Philosophy
- **MVP Features** (UI, content, and blog posts): keep it simple, hardcode defaults, and don't over-engineer.
- **Infrastructure** (scripts, CI/CD, and config): production-grade, configurable, CI/CD-compatible, and with proper error handling.

## Configuration

- **Where settings live:** theme settings, the site URL among them, in `astro-paper.config.ts` (upstream's file, which upstream's `src/config.ts` reads); site-only constants in `src/site-config.ts`.
- **New env var:** when app code reads it, declare it in the `astro.config.ts` env schema and import it from `astro:env`. Set it in each workflow whose build reads it.

## Upstream Theme (AstroPaper)

The site merges upstream AstroPaper with git; `UPSTREAM.md` holds the update procedure, the conflict rules, and the departures table. In a file that also exists upstream, make additions only. Replacing an upstream mechanism needs Kyle's approval, a `SITE-OVERRIDE: <what>` comment on the line above the change, and an `UPSTREAM.md` row.

**Follow AstroPaper's recommendations.** AstroPaper's blog guides (https://astro-paper.pages.dev/) recommend how to configure, customize, and update the theme. Read those recommendations in the guides themselves; `UPSTREAM.md` holds the site's update procedure and its approved departures. Move the site closer to the guides, and don't act outside them. Treat each step and departure that `UPSTREAM.md` records as approved. If a task the guides cover needs any other step they don't recommend, stop and name the conflict to Kyle before any edit.

**Report the AstroPaper check twice:** in the plan, before any edit, and on the final diff, before asking to commit. For every theme setting, front matter field, and upstream file the change touches, read what the guides and upstream's code say about it. When new code shows a value that upstream has a field for, read that field. Report three lists: what follows the guides, what no guide covers, and what conflicts. If a list is empty, say so.

## Git Workflow

Two branches (never delete): `develop` → `main`. All changes via pull requests.

**Before changes:** Docker must be running (push hooks require it). Always `git fetch origin` first. On `develop`, if a sync is pending (see below), run it before anything else. Then pull: `git pull --ff-only origin develop` (fails fast on divergence; diagnose per `--ff-only` block below). In comparisons name the **base** with its remote-tracking ref, not a local mirror: `git log origin/main..develop` (what your local develop carries that main lacks) or `git log origin/main..origin/develop` (the same for what origin already has). `origin/main` is accurate the moment you fetch; a local `main` mirror silently goes stale.

**After a PR merges into develop:** nothing to reconcile — `main` has not moved. Just `git fetch origin && git checkout develop && git pull --ff-only origin develop`.

**To advance `main`:** open a develop → main promotion PR. `main` never receives direct commits. Merge promotion PRs with **Create a merge commit**: a squash or rebase merge takes `develop` out of `main`'s history, and the fast-forward sync below then fails.

**Aligned** means `develop`, `origin/develop`, `main`, and `origin/main` all resolve to the same SHA. **Sync** means make them aligned; a sync request pre-approves every step of the sequence below, including the `develop` checkout and push and the local `main` update. A pending sync — after `git fetch origin`, `git log --oneline origin/develop..origin/main` prints any commit — is itself a standing sync request, because `main` only receives promotion merges.

**After a promotion PR merges into main:** the merge commit leaves `develop` one commit behind, so a sync is pending. **Sync automatically — do not ask** — whenever a sync is pending and the current branch is `develop`. Check at every "Before changes" fetch and whenever Kyle says a promotion PR merged; act on the branch state, not the report. On any other branch, say "sync pending" in one line and continue the task. Preconditions (if any fails, stop and report): `docker info` succeeds (the push runs the push hooks), `git status --porcelain` prints nothing, and `git log origin/develop..develop` prints nothing. Run each command on its own. Run the push in the background and wait for it to finish before any edits, because the push hook builds the working tree. Then verify:
```
git fetch origin
git checkout develop
git pull --ff-only origin develop
git merge --ff-only origin/main
git push origin develop        # background; wait for it to finish
git fetch origin main:main
git rev-parse develop origin/develop main origin/main   # all four must match; any mismatch is a blocker
```

Automatic mode covers only this fast-forward sequence. Any failure, including an `--ff-only` divergence (develop gained commits after the promotion merge), is a blocker: stop per the Blocker Resolution Protocol and wait for direction.

**If `--ff-only` fails:** `git log --oneline HEAD..origin/<branch>` (what origin has, not you) and `git log --oneline origin/<branch>..HEAD` (what you have, not origin) to diagnose divergence, then `git merge origin/<branch> --no-edit && git push`.

PR review fixes go to the **PR's HEAD branch**, not develop. "Update X" means edit the file — does not imply commit.

## Verification Protocol

After any code change:

1. **Search ALL instances** — `git grep -n --untracked "pattern" -- . ':!package-lock.json'` before and after; must reach zero results outside history and posts. Run the same search over the review agents in `~/.claude/agents/` and the project memory, which live outside the repo.
2. **Check docs and interacting systems** — read implementation first, not docs. Verify docs match code. Changed code → check docs/tests/configs; removed tool → run step 1's search for its name.
3. **Quality gates before push** — `npm run build && npm run check:links && npm run test:visual:docker` (all must pass). The link check passes a link it couldn't tell about: name each one the change adds to Kyle, who opens it by hand. Run visual tests via the Docker variant, never the bare `test:visual` — Docker and CI render the baselines, and a native macOS run produces font-rendering pixel diffs that look like regressions but aren't. New blog post exceptions: expect a canonical URL 404 (it resolves on deploy) and listing-page height diffs (update baselines with `npm run test:visual:baseline:docker` — ask first); other failures are real. **Docs-only changes** (docs/, README.md): the build must pass; the link check and visual tests are optional for trivial edits. `weightwatch.yml` monitors page weight nightly against production (real uncompressed bytes, 512KB Club methodology, including third-party trackers; it also reports transfer bytes) — not a push gate; see `scripts/check-live-weight.mjs`.
4. Before committing, report a one-line summary of what you searched and what you fixed, then the AstroPaper check (Upstream Theme).

## Coding Rules

**Security/validation:** Use blocklists for dangerous protocols, not allowlists (allowlists block valid relative URLs). Apply `.trim().min(1).optional()` to all text fields.

**Error handling:** Throw on missing expected resources; don't silently return empty.

**Text parsing:** Use exclusive range end (`pos < range.end`). Track running offsets (not `join('\n').length`). Never `.replace(substring, '')` on repeating content — use position ranges. Always `.trim()` before exact comparison (CRLF vs LF). Handle malformed input: unclosed blocks → extend range to `content.length`.

**Web performance:** Always include `width`/`height` on images (including SVGs) for CLS prevention. `sizes` attribute must match actual container width, not viewport.

**Post slugs:** `getPostUrl()` (`src/utils/getPostPaths.ts`) builds the URL from `post.id` without lowercasing it, and S3 keys are case-sensitive — a mixed-case post directory 404s in production and on Linux CI even though macOS hides it. `tests/unit/post-slug-case.test.mjs` enforces it.

## Review Response Protocol

Fix the **pattern** (all instances of the same issue class), not just the one line a reviewer flagged. When removing a tool, run Verification step 1's search for its name and update every hit outside history and posts. For workflow changes, verify conditional logic — `continue-on-error` + `if: failure()` won't fire the way it reads; capture exit codes explicitly. Run the Verification Protocol before committing.

If stuck in 10+ rounds of similar fixes or environment-specific drift: STOP. Propose a root-cause abstraction before addressing individual lines.

## Blog Prose
- Do not rewrite my narrative voice or "improve" my style.

## Instruction Precedence

In addition to the general order in `~/.claude/CLAUDE.md`, infrastructure rules override MVP rules for:
- Configuration files (astro.config.ts, astro-paper.config.ts, and src/site-config.ts)
- Build scripts, CI/CD workflows
- Test files and test infrastructure

<!-- Keep total CLAUDE.md under 200 lines -->
