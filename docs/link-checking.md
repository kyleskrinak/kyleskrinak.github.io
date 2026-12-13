# Link Checking Process

This document describes the two-tier link verification process for the blog.

## Prerequisites

Before running link checks, you need:

### 1. htmltest Binary

htmltest is not an npm package - it's a standalone Go binary. Install it:

**macOS (Homebrew)**:
```bash
brew install htmltest
```

**Linux / macOS (manual)**:
```bash
# Download latest release
curl -sL https://github.com/wjdp/htmltest/releases/latest/download/htmltest_$(uname -s)_$(uname -m).tar.gz | tar -xz
sudo mv htmltest /usr/local/bin/
```

**Windows (manual)**:
Download from https://github.com/wjdp/htmltest/releases and add to PATH.

**Verify installation**:
```bash
htmltest --version
```

### 2. Playwright Browsers

The two-tier system uses Chromium for browser verification:

```bash
npx playwright install chromium
```

### 3. Browser Mode Configuration

By default, browser verification runs in **headed mode** (best for bot detection bypass).
In CI or Linux environments without a display server, the scripts auto-fallback to headless.

To force headless mode (CI/CD friendly, but more likely to hit bot detection):

```bash
PLAYWRIGHT_HEADED=false npm run check:links
```

To force headed mode (override auto-detection):

```bash
PLAYWRIGHT_HEADED=true npm run check:links
```

**Trade-offs**:
- ✅ **Headed (default)**: Better bot detection bypass, requires display
- ⚠️ **Headless (`PLAYWRIGHT_HEADED=false`)**: Works in CI/CD, Docker, SSH sessions without GUI

**When to use headless mode**:
- CI/CD pipelines and automated checks without display
- Server environments (Docker, SSH, remote machines)
- When you want faster execution without browser UI

### 4. HTTPS Certificate Validation

By default, browser verification uses **strict TLS validation** to catch certificate issues.

To bypass HTTPS errors (useful for testing bot-detected sites):

```bash
PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true npm run check:links
```

**Trade-offs**:
- ✅ **Strict (default)**: Catches expired/invalid certificates, follows documented guidelines
- ⚠️ **Bypass (`PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true`)**: Helps test bot-detected sites, but may miss cert issues

**When to use bypass**:
- Testing sites with known bot detection that also have cert warnings
- Verifying if a failure is due to TLS vs actual broken link
- Local troubleshooting of bot-detected sites

**Do NOT bypass for**:
- Regular link checking (use default strict validation)
- Sites that fail with actual cert errors (document as broken)

## Overview

We use a two-tier approach to verify external links:

1. **Tier 1: htmltest** - Fast, automated link checking via HTTP requests
2. **Tier 2: Playwright** - Real browser verification for links that fail htmltest

This approach minimizes false positives from bot detection while maintaining comprehensive link checking.

## Running Link Checks

### Automated Two-Tier Check (Recommended)

```bash
npm run build
npm run check:links
```

This automatically:
1. Runs htmltest (Tier 1 - fast HTTP checks)
2. Extracts failed URLs
3. Verifies failures with real browser (Tier 2 - Playwright)
4. Reports which URLs work and which are actually broken
5. Suggests ignore list updates

**Use this for regular link checking.**

**Optional Environment Variables:**

```bash
# Use headless mode (CI/CD friendly)
PLAYWRIGHT_HEADED=false npm run check:links

# Bypass HTTPS validation (for cert-warning sites)
PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true npm run check:links

# Combine both
PLAYWRIGHT_HEADED=false PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true npm run check:links
```

### Available Commands

**Two-Tier Check (Recommended):**

```bash
npm run check:links  # Automated: htmltest + Playwright browser verification
```

**Individual Tools:**

```bash
npm run htmltest           # Tier 1 only: Fast HTTP checks
npm run test:links         # Playwright page tests (internal link validation)
npm run htmltest:verbose   # htmltest with detailed output
```

**Note:** `test:links` is Playwright-based page validation (different from htmltest).
Use `check:links` for comprehensive external link verification.

### Manual Tier 1 Check

```bash
npm run build
npm run htmltest
```

This runs only Tier 1 (htmltest) against the built site. It checks:

- Internal links
- External links
- Canonical URLs
- Hash anchors

**Important:** This may report false positives from bot detection. Use `check:links` instead for accurate results.

### Configuration

Link checking is configured in `.htmltest.yml`:

```yaml
DirectoryPath: "dist"
CheckExternal: true
CheckInternal: true
IgnoreCanonicalBrokenLinks: false
IgnoreAltMissing: false
IgnoreAltEmpty: true   # intentional alt="" on decorative/placeholder images
IgnoreDirectoryMissingTrailingSlash: true
IgnoreURLs:
  - "onedrive.live.com"  # Bot detection, works in real browsers
  - "nytimes.com"        # Aggressive rate limiting, works in real browsers
  - "windowsupdate.microsoft.com"  # Windows Update client endpoint, not web-accessible
  # ... etc
```

**Why `IgnoreAltEmpty`**: `alt=""` is the correct markup for a decorative or placeholder image, and this site has three — the lightbox `<img>` placeholder (the script sets `alt` when the dialog opens), the hidden microformats `u-photo` in `PostIdentity.astro`, and the home page's `h-card` photo. htmltest counts each one as `alt text empty`, which produced 99 errors on every run. Together with 49 `src attribute missing` errors from the lightbox placeholder, tier 1 could never exit 0: the early-return fast path below was dead code, and every run paid the full external sweep plus a Chromium launch. `IgnoreAltEmpty` permits an intentional empty alt while a genuinely *missing* alt attribute remains an error, so the flag suppresses no real defect class. `IgnoreAltMissing` stays `false` for that reason — it is the blunter flag and would hide actual omissions.

**Note**: 403 responses and 999 responses (LinkedIn-style anti-bot) are automatically withheld from IgnoreURLs suggestions. 429 responses where the browser is also gated are similarly withheld. Connection/TLS errors are kept visible for investigation — they are not withheld and will fail the run if the browser confirms the URL is unreachable.

## Handling Link Check Failures

When `npm run test:links` reports errors:

### Step 1: Identify Error Types

Common error types:
- **404 Not Found** - Content moved or deleted
- **403 Forbidden** - Bot blocking or access restrictions
- **TLS errors** - Certificate issues
- **Timeouts** - Slow or unavailable sites

### Step 2: Browser Verification (Tier 2)

For URLs that fail htmltest, verify them with a real browser:

```bash
node scripts/check-links.js \
  "https://example.com/url1" \
  "https://example.com/url2"
```

**Optional Environment Variables:**
```bash
# Use headless mode
PLAYWRIGHT_HEADED=false node scripts/check-links.js \
  "https://example.com/url"

# Bypass HTTPS validation
PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true node scripts/check-links.js \
  "https://example.com/url"
```

This script:
- Launches Chromium browser (headed by default, headless with PLAYWRIGHT_HEADED=false)
- Handles JavaScript redirects
- Can bypass bot detection (better in headed mode)
- Reports final status and any redirects
- Uses strict TLS validation by default (set PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true to bypass)

### Step 3: Take Action Based on Results

#### If Verification Yields a Non-Broken or Manual-Review Outcome ✅

The URL does not fail CI. The script distinguishes four outcomes — three where browser verification succeeds, plus one where verification is attempted but considered unreliable for auth-required domains, so the result is reported for manual review:

- **Reachable** — browser returned HTTP 2xx (or a redirect to a 2xx). The URL is reachable in a real browser even though htmltest flagged it. No action needed — the two-tier check has confirmed it works.
- **Withheld** — browser returned 403, 429 (rate-limited/bot-gated), or 999 (LinkedIn-style anti-bot). For 403/999 the resource exists but is gated against automated clients; for 429 the server is rate-limiting and existence of the resource is unconfirmed. The script does NOT suggest adding these to `IgnoreURLs` — leave them in content; the policy treats them as non-broken without permanently skipping them.
- **Temporary** — browser returned any 5xx (500, 502, 503, 504, …). The host answered but could not serve the page. Link rot is a 4xx condition, so a 5xx means the server is unwell, not that the link is wrong; it never counts as broken. A 503 is additionally checked for maintenance-mode page content ("scheduled maintenance", "under maintenance", or "maintenance mode"), with a `Retry-After` header as corroborating evidence — but that only enriches the report label, it is not required to enter this bucket. A navigation timeout also lands here (Playwright's 30s `Timeout … exceeded`, `net::ERR_TIMED_OUT`, `net::ERR_CONNECTION_TIMED_OUT`): a host that never answers is unwell in the same way, and one gnu.org timeout filed issue #412 as broken. Three guards keep this from hiding link rot: a timed-out URL is retried once before it counts (at most 10 retries per run, so a batch of hanging hosts cannot push the job past its time limit; later timeouts get one attempt); if the server sent the document but the page's `load` event never fired (a hanging tracker script, say), that document's status decides the bucket, so a slow 404 page stays broken; and in automated mode a timeout stays broken when htmltest already got a 404 or 410 for the same URL. Only those two codes count: every other 4xx (401/403/429 gates, 405 method, 408 htmltest's own timeout, and so on) describes the request, not the link. Other thrown errors stay broken — DNS failure (`ERR_NAME_NOT_RESOLVED`) is how a dead domain shows up, and refused connections and TLS errors need a person to look. The script does NOT suggest adding these to `IgnoreURLs`.

  **Why the whole 5xx range:** this bucket originally admitted a 503 only when the page carried maintenance-mode text. Hosts that shed load from CI runner IPs — GitHub among them — return a bare 503 with no such text, so those URLs were classified as permanently broken and the nightly job filed issues demanding manual fixes for links that were never broken (issue #391). Broad 5xx acceptance is the correct trade: the cost is that a *permanently* 5xx (or permanently timing-out) URL will not fail CI on its own, which is why the report tells you to watch for the same URL recurring across runs.
- **Unverifiable** — Browser verification returned a failure (`success: false`) *and* the effective URL (original URL or redirect destination) is on a domain that requires authentication (e.g. `linkedin.com`). Because unauthenticated responses on these domains are unreliable — valid profiles and deleted ones can produce the same error — the failure is treated as non-fatal. If the browser succeeds for a LinkedIn URL (2xx → **Reachable**; 403/429/999 → **Withheld**; any 5xx → **Temporary**), it lands in the appropriate bucket instead; this bucket only applies when `success: false`. Reported for manual review but does NOT fail CI.

Do NOT add domains to `AUTH_REQUIRED_DOMAINS` for permanent failures (404s, TLS certificate errors, DNS failures). Timeouts need no entry: they already count as temporary.

#### If Browser Verification Fails ❌

The URL is legitimately broken. Options:

1. **Update the link** if content moved (use Web Archive or search for new location)
2. **Add explanatory note** if site is permanently offline:
   ```markdown
   _Note: The original site has been decommissioned and content was never archived._
   ```
3. **Remove the link** if it no longer adds value
4. **Add to ignore list** if it's a known issue (e.g., `windowsupdate.microsoft.com` requires Windows Update client)

## Example Workflow

### Using Automated Check (Recommended)

```bash
# 1. Build and run automated check
npm run build
npm run check:links

# Output automatically:
# - Runs htmltest
# - Verifies failures with browser
# - Reports results:
#
# ✅ URLs reachable in browser — no action needed:
#   - https://example.com/page
#
# ⚠️  URLs that could not be verified (require authentication — manual review):
#   - https://www.linkedin.com/in/someprofile/
#
# ❌ URLs that are actually broken (need manual fixes):
#   - https://other.example.com/page
#     Reason: net::ERR_NAME_NOT_RESOLVED

# 2. Fix broken links in content
# 3. Manually verify any auth-required URLs listed above
# 4. Re-run check
npm run check:links
```

### Using Manual Process

```bash
# 1. Build and test
npm run build
npm run test:links

# Output shows 5 errors

# 2. Extract failed URLs from output and verify with browser
node scripts/check-links.js \
  "https://www.example.com/article" \
  "https://other.example.com/page"

# 3. Browser verification shows:
#    ✅ example.com - works (two-tier confirmed reachable — no action needed)
#    ❌ other.example.com - fails (update content)

# 4. Fix broken link in content
# 5. Re-run test
npm run test:links
```

## Ignore List Guidelines

Add URL patterns (domain or specific path) to `IgnoreURLs` as a **performance optimization** when:
- ✅ URL **consistently and reproducibly fails htmltest** on every run (structural bot blocking, client app endpoints, persistent rate limiting)
- ✅ Browser verification confirms the URL is reachable (HTTP 2xx)
- ✅ Site is legitimate and trustworthy
- ✅ Without the entry, every run triggers a tier-2 Playwright check for this domain — adding it skips that overhead
- ⚠️  **Never add** 403 or 999 responses (withheld by policy), connection errors, or URLs that also fail in browser
- ⚠️  **Never add** auth-required domains (e.g. `linkedin.com`) — use the unverifiable category instead

Note: `IgnoreURLs` is optional for browser-reachable URLs. The two-tier check already exits 0 for these without an IgnoreURLs entry — adding one only saves the Playwright overhead for domains that fail htmltest every single run.

**Coverage tradeoff:** an `IgnoreURLs` entry suppresses tier-1 htmltest checks for those URLs entirely, not just the tier-2 Playwright overhead. If the URL later 404s or otherwise breaks, neither tier will catch it. Keep the list minimal, prefer scoping to the most-specific URL pattern that resolves the noise, and revisit periodically to confirm entries are still needed.

Do NOT add to ignore list when:
- ❌ URL fails browser verification (genuinely broken - DNS failure, TLS error, connection refused, etc.)
- ❌ URL times out in browser verification (temporary — re-checked next run)
- ❌ Content has moved to new URL
- ❌ Site is permanently offline
- ❌ The failure is transient (intermittent) — tier-2 already handles one-off htmltest failures correctly
- ⚠️  **Policy Exclusions**:
  - 403 responses: withheld by policy (not added even if browser works)
  - 429 responses: withheld (rate-limited/bot-gated; not added even if browser is also gated)
  - 999 responses: withheld by policy (LinkedIn-style anti-bot; not added even if browser works)
  - 5xx responses: temporary (not added; the whole 500–599 range qualifies. A 503 is also probed for maintenance-mode page content, with `Retry-After` as corroborating evidence, to label the report — not to qualify)
  - Connection/TLS errors (no status code): not suggested (real issues to investigate)
  - 404 in both htmltest and browser: genuinely broken (don't ignore)

## Bot-Blocking Patterns

Sites may report different errors to bots vs real browsers:

| Pattern | htmltest Reports | Browser Returns | Action |
|---------|------------------|-----------------|--------|
| **Aggressive bot detection** | 403 | 200 OK | Withheld by policy (403s never added) |
| **LinkedIn-style anti-bot (headless-blocked)** | 999 | 999 (still blocked headless) | Withheld by policy (999s never added) |
| **LinkedIn-style anti-bot (auth-required)** | 999 | ❌ Error/non-withheld | Unverifiable (auth-required; reported but not CI failure) |
| **Softer bot detection** | 404 | 200 OK | No action needed (two-tier confirmed reachable) |
| **Rate limiting — browser clear** | 429 | 200 OK | No action needed (two-tier confirmed reachable) |
| **Rate limiting — both gated** | 429 | 429 gated | Withheld (rate-limited; not added to IgnoreURLs) |
| **Genuinely broken** | 404 | 404 | Do NOT add (link needs fixing) |
| **Proxy issues** | 503 | 200 OK | May add to ignore list |
| **Maintenance page** | 503 | 503 maintenance | Temporary (not added; re-check after maintenance) |
| **Load shedding against CI IPs** | 5xx | 5xx server error | Temporary (not added; re-checked next run) |
| **Host not answering** | timeout | navigation timeout | Temporary (not added; re-checked next run) |

**Key Rule**: Only add to ignore list if the URL **works in browser verification**. If browser also fails, the link is genuinely broken and should be fixed, not ignored.

| Domain | Reason |
|--------|--------|
| `nytimes.com` | Aggressive bot detection (rate limiting) |
| `onedrive.live.com` | Bot-blocking (works fine in real browser) |
| `microsoft.com/store` | Bot detection |
| Government sites (`.gov`) | Often block automated tools for security |

## Automated Checks (GitHub Actions)

### Nightly Link Monitoring

The repository runs automated link checks every night via GitHub Actions:

**Workflow:** `.github/workflows/linkwatch.yml`
**Schedule:** Daily at 6:23 AM UTC
**Process:**
1. Builds the site
2. Installs htmltest and Playwright Chromium
3. Runs `check:links` (two-tier verification)
4. Creates/updates GitHub issue if the check fails

**Issue Reporting:**
- **Title:** "Link check failure report"
- **Trigger:** Either genuinely broken links (failed both htmltest AND browser) or non-network failures — markup, accessibility and internal-reference diagnostics, which bypass tier 2 and fail on their own. The issue body distinguishes the two, because a markup-only run exits before Chromium starts and so has no browser results to show.
- **Auto-filtered:** 403s that work in browser are NOT reported; auth-required domains (linkedin.com) are reported as unverifiable but do NOT fail CI
- **Action:** Review issue, fix broken links; manually verify any unverifiable URLs listed

**View workflow runs:**
```bash
gh workflow view linkwatch.yml
gh run list --workflow=linkwatch.yml --limit 5
```

**Manual trigger:**
```bash
gh workflow run linkwatch.yml
```

The automated workflow uses headless Chromium mode for CI compatibility while maintaining full bot-detection bypass capabilities.

## Maintenance

- Review ignore list quarterly
- Remove domains if sites change their bot policies
- Update this documentation when process changes
- Keep `.htmltest.yml` comments up to date with reasons
- Monitor nightly workflow runs for patterns in failures

## Troubleshooting

### htmltest shows false positives

Run browser verification. If URL works, add to ignore list.

### Browser verification times out

A timeout (after one automatic retry, while the run's budget of 10 retries lasts) counts as temporary and does not fail CI. If the same URL times out on several consecutive runs, check it by hand; to give slow hosts longer, increase the timeout in `scripts/lib/verify-url.js` (default: 30s).

### Too many link errors after migration

Batch verify all external links, update systematically.

### Link works sometimes, fails other times

Intermittent failures suggest rate limiting. Add to ignore list if consistently works in browsers.
