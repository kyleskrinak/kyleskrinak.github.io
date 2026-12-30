# Maintenance Guide

This guide holds the site's maintenance schedule: what runs on its own, what Kyle checks and how often, and what to do when something breaks. Every change it calls for goes through the [standard workflow](./gitflow.md#standard-workflow).

## Dependencies and Monitoring

```mermaid
flowchart LR
  R1["Renovate, Mondays before 9am ET: minor and patch bumps in eight ecosystem groups (TypeScript: patch only), one PR per major or ungrouped update, and a 7-day minimum release age"] --> PR["PR to develop"]
  R2["Renovate security PR: no minimum age, any day"] --> PR
  R3["weekly lock file maintenance PR"] --> PR
  PR --> AU["npm run audit:deps against develop: GO, REVIEW, or BLOCK"]
  AU --> MG["merge to develop"]
  MG --> CV{"critical or high CVE?"}
  CV -- yes --> PN["promotion PR right away"]
  CV -- no --> NX["next promotion"]
  M1["nightly linkwatch: link check fails"] --> IS["tracking issue"]
  M2["nightly weightwatch: production over budget or unreachable"] --> IS
  IS --> PU{"production unreachable?"}
  PU -- yes --> CF["Kyle checks the CloudFront distribution and the latest production-deploy run"]
  CF --> TR
  PU -- no --> TR["Kyle triages on the notice; a session fixes it on his ask; Kyle closes the issue"]
  M3["a linkwatch or weightwatch run fails any other way: a step before the check fails, or weightwatch hits another error, such as a home page that answers but never finishes loading"] --> FN["GitHub's failed-run notice, with no issue comment"]
  FN --> FT["Kyle triages on the notice; a session fixes the cause on his ask"]
```

## Audits

```mermaid
flowchart LR
  G1["every PR to develop"] --> G2["unit-tests, supply-chain-audit, and pr-visual-check; develop requires all three to pass"]
  G3["every push to develop"] --> G4["unit-tests and supply-chain-audit"]
  A1["the quarterly maintenance issue, and each upstream merge"] --> A2["Lighthouse accessibility and performance, light and dark"]
  A3["the quarterly maintenance issue"] --> A4["security settings checklist and inventory check"]
  A2 --> F["Kyle fixes a finding or opens an issue for it"]
  A4 --> F
```

## Maintenance Issues

```mermaid
flowchart LR
  T["maintenance-reminder.yml, the 1st of each month"] --> MI["monthly maintenance issue: the Monthly list"]
  T -- "January, April, July, and October" --> QI["quarterly maintenance issue: the Quarterly list, plus the links that failed every night for a week"]
  MI --> W["Kyle works the list and posts what he found as comments; a session works an item when he asks"]
  QI --> W
  W --> C["Kyle closes the issue when he finishes the list"]
  T -- "a list it can't copy, or a gh error" --> FR["the run fails: GitHub's failed-run notice, and no issue for that list"]
  FR --> RD["a session fixes the cause on Kyle's ask; after any fix reaches main, Kyle dispatches the workflow for each missed list"]
```

## Automated

These run without anyone starting them:

- **`linkwatch.yml`** (nightly): builds the site, runs the [two-tier link check](../link-checking.md), and opens or updates a tracking issue when the link check fails. It also saves the links that didn't work, which the quarterly maintenance issue reads.
- **`weightwatch.yml`** (nightly): measures production's page weight against a 512 KiB budget. It opens or updates the "Live page weight report" issue when the site goes over, and the "Production unreachable" issue when the home page doesn't answer or answers with a status outside 2xx. Any other error fails the run, which then opens no issue. A manual dispatch can set another page or budget, to test either issue.
- **`maintenance-reminder.yml`** (the 1st of each month): opens the monthly maintenance issue, which copies the [Monthly](#monthly) list as checkboxes. In January, April, July, and October it also opens the quarterly maintenance issue from the [Quarterly](#quarterly) list, and adds each link that failed on all of the last seven nights ([Quarterly List](../link-checking.md#quarterly-list)). When it can't collect those links, it opens the issue anyway and says there that the list is missing. It skips a list whose issue for the period is still open, and fails when it can't find the list's heading. A failed run opens no issue for the list it missed, so GitHub's failed-run notice gives the only signal; after any fix reaches main, Kyle dispatches the workflow for each missed list.
- **`resume-review-reminder.yml`** (first Monday of January, April, July, and October): opens the quarterly resume review issue.
- **Renovate** (Mondays before 9am ET): opens dependency PRs to `develop`, plus the weekly lock file maintenance PR. Security PRs skip the 7-day minimum age and the Monday window. See [Supply-Chain Security](./supply-chain.md#automated-updates--renovate).

Kyle owns each maintenance issue: a session works an item when he asks, and he closes the issue when he finishes the list. He posts what he found on each item as a comment, which gives the next issue a baseline to compare against. An item with nothing to report, such as a settings check that passes, needs no comment. [When Something Breaks](#when-something-breaks) covers the linkwatch and weightwatch issues.

## Weekly

- Review the Monday Renovate PRs: run `npm run audit:deps -- --base develop` on each branch, as [Pre-install local audit](./supply-chain.md#pre-install-local-audit--npm-run-auditdeps) describes, before merging it

## Monthly

- Check Cloudflare Web Analytics for traffic patterns
- Review the "Renovate Dependency Dashboard" issue
- Confirm Renovate's security path is live: Dependabot alerts on, Dependabot security updates off, and the latest Mend job log doesn't say `No vulnerability alerts enabled for repo` (see [Required GitHub settings](./supply-chain.md#required-github-settings))

## Quarterly

- Check whether the Node.js version needs an update. An update changes every place that sets it: `node-version` in `.github/actions/setup-node-build/action.yml`, the `Dockerfile` base image, `engines.node` in `package.json`, the prerequisites line in [Getting Started](../getting-started/index.md), the `node:24-alpine` row in [Manual pins](./supply-chain.md#manual-pins-outside-renovate), and the comment at the top of `tests/unit/hero-image-format.test.mjs`
- Review the supply-chain pins that take manual updates: GitHub Action SHAs and the `Dockerfile` base image (see [Manual pins](./supply-chain.md#manual-pins-outside-renovate))
- Review npm `overrides` per the [Dependency Pins](./dependency-pins.md) checklist
- Run the [Lighthouse audit](#lighthouse-audit)
- Run the [security settings checklist](#security-settings-checklist)
- Run the [inventory check](#inventory-check)
- Open each link under "Links that failed every night" in this issue: tick its box if it works, or fix the link if it doesn't (see [Quarterly List](../link-checking.md#quarterly-list))
- Review the link checker's `IgnoreURLs` list per [Ignore List Guidelines](../link-checking.md#ignore-list-guidelines)
- Run the [doc retirement review](#doc-retirement-review)

## Procedures

### Lighthouse Audit

Run it each quarter and after each upstream AstroPaper merge; [Performance Testing](../testing/index.md#performance-testing) names the tool and the report folder. Audit production, `https://kyle.skrinak.com/`, not the `kyleskrinak.github.io` redirect stub. Cover each page type for accessibility and performance, in light and dark mode: the home page, a post, the post list (`/posts/`), the archives, the tag index, a tag page, a category page, search, the presentations index, a presentation, About, the stack page, and the 404 page. Kyle fixes a finding in the same pass or opens an issue for it.

After the run, update the stack page, `src/pages/stack.astro`: the Astro column of its Lighthouse table, from the desktop scores of the three posts the table covers, and the measurement date in the paragraph above the table.

### Security Settings Checklist

- Settings → Advanced Security: secret scanning on and push protection on
- Each workflow in `.github/workflows/` declares a `permissions:` block that grants only what its jobs use
- The deploy role's trust policy in AWS matches [Deploy Role Trust Policy](./deployment.md#deploy-role-trust-policy)

Run these from the repo root; the `aws` line needs AWS credentials:

```bash
R=kyleskrinak/kyleskrinak.github.io
gh api repos/$R --jq .security_and_analysis      # secret scanning and push protection
grep -L 'permissions:' .github/workflows/*.yml   # workflows with no permissions block
gh api repos/$R/actions/oidc/customization/sub   # use_default: true keeps the subject the trust policy expects
aws iam get-role --role-name GitHubPagesDeployer --query 'Role.AssumeRolePolicyDocument.Statement[].Condition'
```

### Inventory Check

Compare the live setup with the two docs that describe it, and fix any doc that has drifted:

- [Deployment Guide: AWS Resources](./deployment.md#aws-resources) and [GitHub Repository Configuration](./deployment.md#github-repository-configuration)
- [GitFlow: Repository Settings](./gitflow.md#repository-settings)

Run these from the repo root; the `aws` lines need AWS credentials. No command prints an ARN, the account ID, a variable's value, or a DNS record's value:

```bash
R=kyleskrinak/kyleskrinak.github.io
gh variable list -R $R --json name --jq '.[].name'
gh secret list -R $R
grep -rhoE '(secrets|vars)\.[A-Z0-9_]+' .github/workflows .github/actions | sort -u   # what workflows read; compare with both lists (GitHub supplies GITHUB_TOKEN)
gh api repos/$R --jq '{allow_merge_commit, allow_squash_merge, allow_rebase_merge, merge_commit_title, merge_commit_message}'
gh api repos/$R/branches/develop/protection
gh api repos/$R/branches/main/protection
gh api repos/$R/rulesets                         # [] means no rulesets
gh api repos/$R/actions/permissions/workflow     # default_workflow_permissions, can_approve_pull_request_reviews
gh api repos/$R/environments --jq '.environments[].name'
gh api repos/$R/environments/production/deployment-branch-policies
gh api repos/$R/environments/github-pages/deployment-branch-policies
gh api repos/$R/pages
D=$(gh variable get AWS_CLOUDFRONT_DISTRIBUTION_ID -R $R)
aws cloudfront get-distribution-config --id "$D" --query 'DistributionConfig.{root:DefaultRootObject,origins:Origins.Items[].{domain:DomainName,oac:OriginAccessControlId},errors:CustomErrorResponses,cache:DefaultCacheBehavior.CachePolicyId,fn:DefaultCacheBehavior.FunctionAssociations.Items[].EventType,cert:ViewerCertificate.{source:CertificateSource,minTls:MinimumProtocolVersion},aliases:Aliases.Quantity,logging:Logging.Enabled}'
B=$(gh variable get AWS_S3_BUCKET -R $R)
aws s3api get-public-access-block --bucket "$B"
aws s3api get-bucket-policy --bucket "$B" --query Policy --output text | jq '.Statement[] | {Effect, Principal, Action, conditionKeys: [.Condition[]? | keys[]]}'
Z=$(aws route53 list-hosted-zones-by-name --dns-name skrinak.com --query 'HostedZones[0].Id' --output text)
aws route53 list-resource-record-sets --hosted-zone-id "$Z" --query "ResourceRecordSets[?Name=='kyle.skrinak.com.'].{name:Name,type:Type}"
C=$(aws cloudfront get-distribution-config --id "$D" --query 'DistributionConfig.ViewerCertificate.ACMCertificateArn' --output text)
aws acm describe-certificate --region us-east-1 --certificate-arn "$C" --query 'Certificate.{status:Status,notAfter:NotAfter,eligible:RenewalEligibility,renewal:RenewalSummary.RenewalStatus}'
V=$(aws acm describe-certificate --region us-east-1 --certificate-arn "$C" --query "Certificate.DomainValidationOptions[?DomainName=='*.skrinak.com'].ResourceRecord.Name | [0]" --output text)
aws route53 list-resource-record-sets --hosted-zone-id "$Z" --query "ResourceRecordSets[?Name=='$V'].{name:Name,type:Type}"   # the validation CNAME; ACM renews the certificate only while it exists
```

### Doc Retirement Review

1. For each file in `docs/`, plus `README.md`, name its reader: Kyle, a public visitor, or a Claude session.
2. Put each doc without a reader on a retirement list. Kyle approves each retirement.
3. Retire a doc with `git rm`, then grep the tree for links to it and fix each one. Git history keeps the old text, so the doc gets no archive copy.
4. Cut any placeholder text, "future content" list, or "coming soon" line. When Kyle wants the work done, he opens an issue for it.
5. Where a doc restates a step that CLAUDE.md holds, replace the restatement with a link.

## When Something Breaks

- **A change breaks production**: roll back through `develop`, as [If Production Breaks](./gitflow.md#if-production-breaks) describes.
- **Production unreachable**: an outage opens two issues. Linkwatch's run, scheduled for 06:23 UTC, opens the "Link check failure report" issue, because each page's canonical URL points at production. Weightwatch's run, scheduled for 06:47 UTC, opens the "Production unreachable" issue. Check the CloudFront distribution and the latest production-deploy run; [Deployment Guide: Troubleshooting](./deployment.md#troubleshooting) lists the checks.
- **A linkwatch or weightwatch issue**: the monitor comments on its issue every night the failure lasts, and it never closes the issue. Kyle triages the issue when its notice arrives, a session fixes it when he asks, and Kyle closes the issue once the fix ships. When the comments stop without a fix and the monitor's nightly runs still succeed, the failure cleared on its own, and Kyle closes the issue then. Each monitor comments only when its check reports a failure: a failed link check, production over budget, or an unreachable production. Any other failure ends the run without a comment, and GitHub's failed-run notice then gives the only signal. Those failures include a failed step before the check, such as linkwatch's build, and any other weightwatch error, such as a home page that answers but never finishes loading.
- **A security advisory**: Kyle decides when the Renovate security PR arrives. A critical or high advisory gets a promotion right away, after the audit. A moderate or low one rides the Monday batch.
- **Lost or broken infrastructure**: git holds the source, and the [AWS Resources](./deployment.md#aws-resources) list says how to recreate each piece.

## Manual Checks

```bash
npm run build               # Verify build succeeds
npm run test:visual:docker  # Check for visual regressions
npm run check:links         # Validate all links
npm run check:live-weight   # Production page weight against the 512 KiB budget
```

See also:
- [Troubleshooting Guide](./troubleshooting.md) - Common issues
