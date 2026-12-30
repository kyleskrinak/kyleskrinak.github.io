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
- Telling a TLS failure from a dead link
- Local troubleshooting of bot-detected sites

**Do NOT bypass for**:
- Regular link checking (use default strict validation)
- Sites that fail with actual cert errors (the check counts those links as dead)

## Overview

We use a two-tier approach to verify external links:

1. **Tier 1: htmltest** - Fast, automated link checking via HTTP requests
2. **Tier 2: Playwright** - Real browser verification for links that fail htmltest

The check gives each link that fails htmltest one of three outcomes:

| Outcome | What it means | Check |
|---------|---------------|-------|
| ✅ **Works** | The page loaded in the browser. | Passes |
| ❔ **Couldn't tell** | Something stopped the check, and nothing proves the link works or proves it dead. | Passes |
| ❌ **Dead** | The evidence says a reader can't use the link. | Fails |

[Step 3](#step-3-take-action-based-on-results) lists what puts a link in each one. Markup, accessibility, and internal-reference failures from htmltest fail the check on their own.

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
4. Checks each DNS failure once more, at least a minute after that link's first look
5. Reports each link as works, couldn't tell, or dead, with the reason and a page that holds it
6. Marks with `*` each working link that `IgnoreURLs` may take

**Use this for regular link checking.**

**Optional Environment Variables:**

```bash
# Use headless mode (CI/CD friendly)
PLAYWRIGHT_HEADED=false npm run check:links

# Bypass HTTPS validation (for cert-warning sites)
PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true npm run check:links

# Combine both
PLAYWRIGHT_HEADED=false PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true npm run check:links

# Save the links that didn't work as JSON (full site check only)
LINK_RESULTS_FILE=link-results.json npm run check:links
```

`LINK_RESULTS_FILE` saves every link that came out dead or couldn't tell, each with its reason and pages. Linkwatch sets it each night, and the [quarterly list](#quarterly-list) reads the files. The check writes no file when htmltest reports errors that the script can't account for, because an empty list would record a good load for every link.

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

**Important:** htmltest alone fails live links whose sites block bots. Use `check:links` instead.

### Configuration

`.htmltest.yml` configures link checking:

```yaml
DirectoryPath: "dist"
CheckExternal: true
CheckInternal: true
IgnoreCanonicalBrokenLinks: false
IgnoreAltMissing: false
IgnoreAltEmpty: true   # alt="" on decorative/placeholder images
IgnoreDirectoryMissingTrailingSlash: true
IgnoreURLs:
  - "onedrive.live.com"  # Bot detection, works in real browsers
  - "nytimes.com"        # Aggressive rate limiting, works in real browsers
  - "windowsupdate.microsoft.com"  # Windows Update client endpoint, not web-accessible
  # ... etc
```

**Why `IgnoreAltEmpty`**: `alt=""` is the correct markup for a decorative or placeholder image, and this site has three — the lightbox `<img>` placeholder (the script sets `alt` when the dialog opens), the hidden microformats `u-photo` in `PostIdentity.astro`, and the home page's `h-card` photo. htmltest counts each one as `alt text empty`, which produced 99 errors on every run. Together with 49 `src attribute missing` errors from the lightbox placeholder, tier 1 could never exit 0: the early-return fast path below was dead code, and every run paid the full external sweep plus a Chromium launch. `IgnoreAltEmpty` permits an empty alt while a genuinely *missing* alt attribute remains an error, so the flag suppresses no real defect class. `IgnoreAltMissing` stays `false` for that reason — it is the blunter flag and would hide actual omissions.

**Note**: The report never marks a link with `*` when htmltest got a 403, a 999 (LinkedIn-style anti-bot), or no status at all. The first two are bot blocks, and a missing status means a TLS or connection error worth a look.

## Handling Link Check Failures

When `npm run check:links` reports errors:

### Step 1: Identify Error Types

Common error types:
- **404 Not Found** - Content moved or deleted
- **403 Forbidden** - Bot blocking or access restrictions
- **TLS errors** - Certificate issues
- **Timeouts** - Slow or unavailable sites

### Step 2: Browser Verification (Tier 2)

`check:links` runs this step on its own. To check a few URLs by hand in a real browser:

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

The rules below settle each link, in this order:

1. **A 2xx in the browser means the link works**, whatever htmltest got.
2. **The site's own domain gets no excuse.** Any other result there is dead. The rule covers a link that redirects to the site as well. A new post's canonical URL gives a 404 until the deploy.
3. **A sign-in domain is never dead.** LinkedIn gives crawlers the same errors for live and deleted profiles, 404s among them. The rule looks at the URL where the browser ended up, so it covers a redirect to a sign-in domain.
4. **Proof of a dead link comes next**: the browser got a 404 or 410, a DNS failure happened twice, a TLS or certificate error stopped the page, or the URL is invalid.
5. **An htmltest 404 or 410 counts** when the browser couldn't tell.
6. **Everything else is couldn't tell.**

#### Works ✅

The page loaded. No action needed.

#### Couldn't Tell ❔

The check passes, but nothing proves the link works. These results land here:

- A 403, 429, or 999, which come from bot blockers and rate limits
- Any other 4xx except 404 and 410, because those codes describe the request and not the link
- Any 5xx. Hosts that shed load from CI runner IPs, GitHub among them, return a bare 503 for live pages, and the nightly job once filed issues about them (issue #391). The report adds "maintenance page" when a 503 page says so.
- A timeout, after one retry. One gnu.org timeout once filed an issue about a live page (issue #412).
- A dropped or refused connection, or no response
- A sign-in domain, unless the page loads
- A DNS failure that got no second look
- Any error the script doesn't know

**Before a push**, open each couldn't-tell link that your change adds, by hand. Fix it if it doesn't load. A link that keeps failing at night reaches the [quarterly list](#quarterly-list).

Three details decide borderline cases:

- **Retries:** a run has 10 retries. Timeouts and second looks at DNS failures share them, so a batch of hanging hosts can't push the nightly job past its time limit. Once a run spends them, a timeout gets one attempt, and a DNS failure gets no second look.
- **Slow pages:** when the server sent the document but the page never finished loading (a hanging tracker script, say), the document's status decides. A slow 404 page stays dead.
- **New sign-in domains:** add a domain to `AUTH_REQUIRED_DOMAINS` in `scripts/lib/bucket-link-results.js` only when it answers signed-out visitors with errors for live pages. Don't add one to silence a 404, a TLS error, or a DNS failure. Timeouts and blocks need no entry, because they already pass.

#### Dead ❌

The check fails, and the link needs a fix. Options:

1. **Update the link** if the content moved (use the Web Archive or search for the new location)
2. **Add an explanatory note** if the site is permanently offline:
   ```markdown
   _Note: The site's owner took it down, and no archive holds the content._
   ```
3. **Remove the link** if it no longer adds value
4. **Add it to the ignore list** if a browser can't open it by design (e.g., `windowsupdate.microsoft.com` requires the Windows Update client)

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
# ✅ Works — the page loaded in the browser, so these need no action:
#   - https://example.com/page
#     the browser got a 200; on /posts/some-post/
#
# ❔ Couldn't tell — the check passes, but nothing proves these links work:
#   - https://news.example.com/story
#     the browser got a 403; on /posts/some-post/ and 2 more pages
#
# ❌ Dead — these need a fix:
#   - https://other.example.com/page
#     DNS failure twice (net::ERR_NAME_NOT_RESOLVED); on /posts/other-post/

# 2. Fix the dead links in content
# 3. Open by hand each couldn't-tell link that your change adds
# 4. Re-run check
npm run check:links
```

### Using Manual Process

```bash
# 1. Build and test
npm run build
npm run htmltest

# Output shows 2 errors

# 2. Extract failed URLs from output and verify with browser
node scripts/check-links.js \
  "https://www.example.com/article" \
  "https://other.example.com/page"

# 3. Browser verification shows:
#    ✅ www.example.com - works (no action needed)
#    ❌ other.example.com - dead (update content)

# 4. Fix the dead link in content
# 5. Re-run the check
npm run check:links
```

## Ignore List Guidelines

Add URL patterns (domain or specific path) to `IgnoreURLs` as a **performance optimization** when:
- ✅ URL **consistently and reproducibly fails htmltest** on every run (structural bot blocking, client app endpoints, or persistent rate limiting)
- ✅ The check reports that the link works (HTTP 2xx in the browser)
- ✅ Site is legitimate and trustworthy
- ✅ Without the entry, every run triggers a tier-2 Playwright check for this domain — adding it skips that overhead
- ⚠️  **Never add** a link when htmltest got a 403, a 999, or a connection error, or when the link also fails in the browser
- ⚠️  **Never add** sign-in domains (e.g. `linkedin.com`); the check already passes them as couldn't tell

Note: `IgnoreURLs` is optional for links that work in the browser. The two-tier check already exits 0 for these without an IgnoreURLs entry — adding one only saves the Playwright overhead for domains that fail htmltest every single run.

**Coverage tradeoff:** an `IgnoreURLs` entry suppresses tier-1 htmltest checks for those URLs entirely, not just the tier-2 Playwright overhead. If the URL later 404s or otherwise breaks, neither tier will catch it. Keep the list minimal, prefer scoping to the most-specific URL pattern that resolves the noise, and revisit periodically to confirm entries are still needed.

Do NOT add to ignore list when:
- ❌ The check reports the link as dead
- ❌ The check couldn't tell (403, 429, 999, 5xx, timeout, or dropped connection); it already passes, and an entry would keep the link off the quarterly list
- ❌ Content has moved to a new URL
- ❌ Site is permanently offline
- ❌ The failure is transient (intermittent); tier 2 already handles one-off htmltest failures

## Bot-Blocking Patterns

Sites may report different errors to bots vs real browsers:

| Pattern | htmltest Reports | Browser Returns | Outcome |
|---------|------------------|-----------------|---------|
| **Aggressive bot detection** | 403 | 200 OK | Works (never add a 403 to `IgnoreURLs`) |
| **Bot detection that also stops the browser** | 403 | 403 or a dropped connection | Couldn't tell |
| **LinkedIn-style anti-bot** | 999 | 999, 404, or a sign-in page error | Couldn't tell |
| **Softer bot detection** | 404 | 200 OK | Works |
| **Rate limiting, browser clear** | 429 | 200 OK | Works |
| **Rate limiting, both gated** | 429 | 429 | Couldn't tell |
| **Page gone** | 404 | 404 | Dead |
| **Page gone, browser blocked** | 404 or 410 | 403, 5xx, or timeout | Dead |
| **Proxy issues** | 503 | 200 OK | Works |
| **Maintenance or load shedding** | 5xx | 5xx | Couldn't tell |
| **Host not answering** | timeout | timeout | Couldn't tell |
| **Domain gone** | no status | DNS failure, twice | Dead |

**Key Rule**: Only add to the ignore list a link that **works in browser verification**.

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
4. Creates or updates a GitHub issue if the check fails
5. Saves the links that didn't work as the `link-results` artifact, which GitHub keeps for 30 days

**Issue Reporting:**
- **Title:** "Link check failure report"
- **Trigger:** Either dead links or non-network failures: markup, accessibility, and internal-reference diagnostics, which bypass tier 2 and fail on their own. The issue body distinguishes the two, because a markup-only run exits before Chromium starts and so has no browser results to show.
- **No issue for:** links that work in the browser, and links the check couldn't tell about. When another failure opens an issue, its report lists both as context.
- **Action:** Review the issue, and fix the dead links

**View workflow runs:**
```bash
gh workflow view linkwatch.yml
gh run list --workflow=linkwatch.yml --limit 5
```

**Manual trigger:**
```bash
gh workflow run linkwatch.yml
```

The workflow runs Chromium in headless mode, because CI has no display. Some bot blockers stop headless Chromium and let a headed browser through, so a link can work on a laptop and come out as couldn't tell at night.

### Quarterly List

In January, April, July, and October, `maintenance-reminder.yml` adds a list to the quarterly maintenance issue: each link that failed on every one of the last seven nights that linkwatch saved. `scripts/link-history.mjs` builds it from the saved artifacts.

- **To clear a link**, open it. Tick its box if it works, or fix it if it doesn't. The next quarterly issue leaves out a ticked link, and the one after that, six months on, lists it again if it still fails.
- **One good load** in the seven nights keeps a link off the list.
- **With fewer than seven saved nights** in the last 14 days, the issue says the history is too short and lists nothing.
- **If the step that collects the results fails**, the issue still opens, and it says the list is missing.

## Maintenance

- Review ignore list quarterly
- Remove domains if sites change their bot policies
- Update this documentation when process changes
- Keep `.htmltest.yml` comments up to date with reasons
- Monitor nightly workflow runs for patterns in failures

## Troubleshooting

### htmltest fails a link that works

Run `check:links`, which passes a link that loads in the browser. Add the link to the ignore list only if it meets the [guidelines](#ignore-list-guidelines).

### Browser verification times out

A timeout counts as couldn't tell and doesn't fail the check, unless htmltest got a 404 or 410 or the link is on the site's own domain. To give slow hosts longer, increase the timeout in `scripts/lib/verify-url.js` (default: 30 seconds).

### Too many link errors after migration

Batch verify all external links, update systematically.

### Link works sometimes, fails other times

Intermittent failures suggest rate limiting. The check passes them, and one good load in a week keeps the link off the quarterly list.
