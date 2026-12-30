## Description

Brief summary of the changes in this PR.

## Type of Change

- [ ] Feature (non-breaking change which adds functionality)
- [ ] Fix (non-breaking change which fixes an issue)
- [ ] Chore (maintenance, dependencies, and configuration)
- [ ] Docs (documentation update)
- [ ] Breaking change (feature or fix that would cause existing functionality to change)

## Checklist

### Code Quality

- [ ] Code follows project conventions (ESLint, TypeScript, and Prettier).
- [ ] No hardcoded secrets, tokens, or sensitive data.
- [ ] Type safety: no `@ts-ignore` without justification.
- [ ] Comments explain complex logic.

### Testing & Validation

- [ ] Local build succeeds: `npm run build`.
- [ ] Visual regression tests pass: `npm run test:visual:docker` (CI runs them on PRs to develop).
- [ ] `npm run check:links` finds no new dead links, and each new link it couldn't tell about opens by hand (nightly linkwatch checks again after the promotion to `main`).
- [ ] `npm run test:console` passes (no JavaScript console errors).
- [ ] Local preview works: `npm run preview` (if UI changes).
- [ ] CI passes on the PR into `develop` (GitHub Actions).
- [ ] `.env.example` documents each new environment variable (if the change adds one).

### Configuration

- [ ] A config change follows the Configuration section of `CLAUDE.md` (if config changed).

### Documentation

- [ ] Inline code comments and the README match the change.
- [ ] A search for the patterns this change touches finds no stale hits (`CLAUDE.md`, Verification Protocol step 1).
- [ ] The docs describe any deployment or setup impact.

### Security & Performance

- [ ] No new dependencies without justification and security review.
- [ ] No hardcoded API endpoints or domains; use config/env where applicable.
- [ ] No performance regression (e.g., new script loads efficiently).

## Related Issues

References #(issue number). Closing keywords (`Closes #N`) go in the promotion PR to `main`; see `docs/operations/gitflow.md`.

## Additional Context

Add any other context or reasoning for the change.
