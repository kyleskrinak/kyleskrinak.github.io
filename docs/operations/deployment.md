# Deployment Guide

This document describes how kyle.skrinak.com deploys, the AWS resources and GitHub settings the deploy depends on, and how to recreate each one.

## Overview

- **`production-deploy.yml`** builds the site and deploys it to AWS S3 + CloudFront. It runs on every push to `main`, which only a promotion merge makes, and on a manual dispatch from `main`.
- **`pages-stub.yml`** publishes the redirect stub in `.github/pages-stub/` to GitHub Pages, so old kyleskrinak.github.io links land on kyle.skrinak.com. [GitFlow: Pages](./gitflow.md#pages) covers its settings.

## AWS Production Deployment

### Process

1. A promotion PR merges into `main`, or someone runs the workflow by hand: Actions → Production (AWS S3 + CloudFront) → Run workflow, from `main`. The `production` environment accepts deploys from `main` only, so a dispatch from any other branch fails.
2. The workflow builds the site with `npm run build:ci`.
3. It refreshes the archive and resume PDFs through `ensure-release-pdfs`, which regenerates a PDF only when its source changed and keeps each one in a GitHub release (`archive-pdfs`, `resume-pdf`).
4. It assumes the deploy role through GitHub OIDC and syncs `dist/` to S3 in two passes (see [Cache Headers](#cache-headers)).
5. It invalidates the CloudFront path `/`.
6. The site is live at https://kyle.skrinak.com/.

The workflow's "Check Cloudflare production token presence" step stops the deploy before the build when the `CLOUDFLARE_TOKEN_PROD` secret holds no value. The env schema in `astro.config.ts` marks the token optional, and `CloudflareBeacon.astro` renders the analytics beacon only when the build has the token, so without that step a build with no token would succeed and deploy pages with no beacon.

### Cache Headers

The S3 sync sets two cache tiers:

- **`_astro/` and Pagefind's hashed files**: 1 year with the `immutable` flag. The build puts a content hash in the names of the `_astro/` files and of Pagefind's `.pf_meta`, `fragment/`, and `index/` files, so changed content always arrives under a new name.
- **Everything else**, HTML and any JS or CSS outside `_astro/`: 5 minutes (`max-age=300`). This tier holds Pagefind's fixed-name files: `pagefind-entry.json`, `pagefind.js`, the `wasm.*.pagefind` files, and Pagefind's UI, worker, and highlight files. `pagefind-entry.json` names the current build's hashed files, and the deploy deletes the previous build's, so a year-long cache on the entry could send search to files that no longer exist. The resume's `.docx` and `.txt` get the same header, with an explicit Content-Type.

The invalidation covers `/` only; every other page relies on its 5-minute `max-age`.

### AWS Resources

Each entry says how to recreate it. The deploy role's two policies follow the list.

- **S3 bucket `kyle.skrinak.com`**: holds the built site. All four Block Public Access settings are on, and the bucket policy grants `cloudfront.amazonaws.com` `s3:GetObject` and `s3:ListBucket` only when `AWS:SourceArn` names the distribution. Recreate: create the bucket with Block Public Access on, add that bucket policy once the distribution exists, set `AWS_S3_BUCKET` to the bucket's name, and run `production-deploy.yml` from `main` to fill it.
- **CloudFront distribution**: serves the bucket at kyle.skrinak.com. Recreate: create a distribution with the settings below, then set `AWS_CLOUDFRONT_DISTRIBUTION_ID` to the new ID.
  - Origin: the bucket's S3 REST endpoint, with an origin access control that signs every request (SigV4)
  - Default root object: `index.html`; the function passes `/` through and leaves it to this setting
  - Custom error response: 404 → `/404.html`, with response code 404 and an error caching TTL of 0
  - Cache policy: the managed `CachingOptimized` policy, which ignores query strings
  - Viewer request: the `Redirect_Trailing_Slash` function
  - Alternate domain: `kyle.skrinak.com`, with the ACM certificate below
- **ACM certificate `*.skrinak.com`**: in `us-east-1`, the only region CloudFront reads certificates from. ACM validates it through a CNAME record in the Route 53 zone and renews it only while that record exists. Recreate: request the certificate in ACM in `us-east-1`, and add its validation CNAME to the Route 53 zone.
- **Route 53 hosted zone `skrinak.com`**: holds an A alias record that points kyle.skrinak.com at the distribution, the certificate's validation CNAME, and the TXT record that verifies the site for Google Search Console. Recreate: add the alias record, and add the TXT value that Search Console gives.
- **CloudFront function `Redirect_Trailing_Slash`**: adds trailing slashes and answers the legacy-URL redirects. [`infra/cloudfront/redirect-trailing-slash.js`](../../infra/cloudfront/redirect-trailing-slash.js) holds the source, and `infra/cloudfront/test-cases.json` holds its tests. Recreate or update: `./infra/cloudfront/deploy.sh` stages and tests it, `--publish` promotes it to LIVE, `--verify` checks production with curl and changes nothing, `--list-rollbacks` lists the saved LIVE snapshots, and `--rollback FILE` republishes a saved LIVE snapshot (`--yes` skips its confirmation prompt). The script needs admin credentials, not the deploy role.
- **CloudFront access logging**: off. The log bucket `kyle-skrinak-com-cf-logs` exists. `./infra/cloudfront/enable-logging.sh --apply` creates the log bucket when it's missing and turns logging on, `--disable` turns it off, and `--verify` shows the current state.
- **IAM OIDC provider** for `token.actions.githubusercontent.com`, with the audience `sts.amazonaws.com`. Recreate: IAM → Identity providers → Add provider → OpenID Connect.
- **IAM role `GitHubPagesDeployer`**: the deploy role, with the trust policy and permissions policy below. Recreate: create the role with both policies, and set `AWS_DEPLOY_ROLE` to its name.

### Deploy Role Trust Policy

`production-deploy.yml`'s job names the `production` environment, so the OIDC token GitHub issues carries the subject `repo:kyleskrinak/kyleskrinak.github.io:environment:production`, not a branch ref. The environment's branch rule supplies the `main`-only limit.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:kyleskrinak/kyleskrinak.github.io:environment:production"
        }
      }
    }
  ]
}
```

### Deploy Role Permissions Policy

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:ListBucket",
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject"
      ],
      "Resource": [
        "arn:aws:s3:::kyle.skrinak.com",
        "arn:aws:s3:::kyle.skrinak.com/*"
      ]
    },
    {
      "Effect": "Allow",
      "Action": [
        "cloudfront:CreateInvalidation"
      ],
      "Resource": "arn:aws:cloudfront::ACCOUNT_ID:distribution/DISTRIBUTION_ID"
    }
  ]
}
```

### GitHub Repository Configuration

Settings → Secrets and variables → Actions holds both tables below. GitHub doesn't mask variables, so the deploy logs print them; secrets hold the values that must stay private. To recreate an entry, add it under the **Variables** or **Secrets** tab with the same name.

**Repository Variables**:
| Variable Name | Read by | Value |
|---------------|---------|-------|
| `AWS_ACCOUNT_ID` | `production-deploy.yml` | The AWS account ID |
| `AWS_DEPLOY_ROLE` | `production-deploy.yml` | `GitHubPagesDeployer` |
| `AWS_REGION` | `production-deploy.yml` | `us-west-2` |
| `AWS_S3_BUCKET` | `production-deploy.yml` | `kyle.skrinak.com` |
| `AWS_CLOUDFRONT_DISTRIBUTION_ID` | `production-deploy.yml` | The CloudFront distribution ID |

**Repository Secrets**:
| Secret Name | Read by | Value |
|-------------|---------|-------|
| `CLOUDFLARE_TOKEN_PROD` | `production-deploy.yml` (as `PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN`) | Cloudflare Web Analytics token |

GitHub supplies `GITHUB_TOKEN` to every run; it needs no entry.

`production-deploy.yml` stops before the build when `CLOUDFLARE_TOKEN_PROD` holds no value, and `gh secret list` shows which secrets the repo holds, without their values.

## Environment Variables

[Build & Configuration Guide: Configuration](./build-configuration.md#configuration) lists the variables that app code reads, and [GitFlow: Environment Variables](./gitflow.md#environment-variables) covers local builds.

**How Analytics Work**:
- The Cloudflare beacon loads only in production (`import.meta.env.PROD === true`) when the build sets the token
- Respects Do Not Track (DNT) and Global Privacy Control (GPC) signals
- No cookies, minimal data collection
- See [Build & Configuration Guide: Analytics](./build-configuration.md#analytics) for the analytics configuration

## Monitoring Deployments

### GitHub Actions

View deployment status in the repository Actions tab:
- Production: https://github.com/kyleskrinak/kyleskrinak.github.io/actions?query=branch%3Amain

### CloudFront

The AWS CloudFront console shows the distribution's cache statistics under Reports & analytics, and each invalidation's status on the distribution's Invalidations tab.

## Troubleshooting

### Build Fails

1. Check GitHub Actions logs for specific errors
2. Run `npm run build` locally to reproduce
3. Check for YAML parsing errors in front matter
4. Ensure all images and assets are accessible

### S3 Upload Fails

1. Verify AWS credentials and permissions
2. Check `AWS_S3_BUCKET` in the repo variables
3. Ensure the deploy role's trust policy matches the subject in [Deploy Role Trust Policy](#deploy-role-trust-policy)
4. Review CloudTrail for `AccessDenied` errors

### CloudFront Not Updating

1. Verify `AWS_CLOUDFRONT_DISTRIBUTION_ID` in the repo variables
2. Check CloudFront invalidation status in AWS console
3. Wait up to 5 minutes: the invalidation covers `/` only, and every other page refreshes when its `max-age` runs out
4. Clear browser cache or use incognito mode

## Local Preview

Build and preview locally before deploying:

```bash
npm run build
npm run preview
# Visit http://localhost:4321
```

## Rollback

`main` takes only promotion PRs, so a rollback reverts the promotion through `develop`: `git revert -m 1 <promotion-merge-commit>` on a branch off `develop`, a PR to `develop`, and then a promotion PR. The deploy on that merge syncs S3 and invalidates the CloudFront cache, and the rollback goes live within minutes. [GitFlow: If Production Breaks](./gitflow.md#if-production-breaks) lists the steps.

A manual dispatch redeploys `main`'s tip. Re-running an older deploy run redeploys that run's commit, and production then differs from `main` until the next deploy. Roll back with the revert in [If Production Breaks](./gitflow.md#if-production-breaks) instead.

## Automated Quality Gates

PRs to `develop` must pass three checks: unit tests, the npm signature audit, and visual regression ([GitFlow: Key Rules](./gitflow.md#key-rules)). Additional quality checks run on a schedule:

### Visual Regression Testing

**Workflow**: `pr-visual-check.yml` — runs on PRs targeting `develop`.
Compares screenshots against the baselines in `tests/visual/visual-regression.spec.ts-snapshots/`, then runs the `seo` project against the same preview server. That second step covers machine-readable markup contracts a screenshot diff cannot see — robots directives, canonical URLs, and the representative h-card.
On failure, the workflow uploads the diff images as an artifact. To update baselines after an intentional visual change, run `npm run test:visual:baseline:docker` (matches CI's Ubuntu font rendering — a bare macOS baseline will fail this gate on font-height drift alone) and commit the new snapshots.

### Link Validation

The nightly `linkwatch.yml` workflow runs the link check:
- Runs htmltest + browser verification
- Opens or updates a GitHub issue when the link check fails
- Rechecks each htmltest link failure in a browser. Only a dead link fails the check. The report also lists the links that load in the browser and the links the check couldn't tell about
- Saves the links that didn't work, for the quarterly maintenance issue

See also:
- [Visual Regression Testing](../testing/visual-regression.md): visual regression details
- [Link Checking Process](../link-checking.md): the link validation workflow

## Common Build & Configuration Issues

### Pagefind Search Not Working

**Symptoms**: Search functionality missing or broken in production

**Check**:
1. Verify search assets exist: `aws s3 ls s3://kyle.skrinak.com/pagefind/`
2. Check that the metadata file the live `pagefind-entry.json` names exists. Read `languages.en.hash` from `curl -s https://kyle.skrinak.com/pagefind/pagefind-entry.json`; the value already carries its `en_` prefix. Then `curl -sI https://kyle.skrinak.com/pagefind/pagefind.<hash>.pf_meta` should return 200. The deploy's first sync deletes the previous build's hashed files, its second sync uploads the new `pagefind-entry.json`, and CloudFront can serve the old entry for up to 5 minutes after that (see [Cache Headers](#cache-headers)). A 404 that lasts longer means the deploy failed between the two syncs, or the entry still carries the 1-year header: `curl -sI` on the entry should show `max-age=300`. A manual dispatch of the deploy from `main` uploads the entry again, and a CloudFront invalidation of `/pagefind/*` clears an entry with the old header.
3. Check the browser console for errors

**Reference**: [Build & Configuration Guide](./build-configuration.md#pagefind)

### Deployment Stuck or Not Progressing

**Check**:
1. View workflow logs: GitHub Actions → Production workflow
2. Verify AWS credentials are valid
3. Check AWS IAM role permissions
4. Ensure S3 bucket exists and is accessible
