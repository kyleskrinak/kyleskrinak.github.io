#!/usr/bin/env node
/**
 * Automated two-tier link checking process
 *
 * Usage:
 *   npm run check:links                    # Full site check (htmltest + browser)
 *   node scripts/check-links.js <url> ...  # Manual URL verification
 *
 * Process (full site check):
 * 1. Run htmltest (fast automated checks)
 * 2. Extract failed URLs
 * 3. Verify failures with real browser (Playwright)
 * 4. Give each DNS failure a second look
 * 5. Report each link as works, dead, or couldn't tell; only a dead link fails
 *
 * Set LINK_RESULTS_FILE to a path to save the links that didn't work as JSON
 * (full site check only). linkwatch.yml saves one each night, and
 * link-history.mjs reads them.
 *
 * Process (manual URLs):
 * 1. Verify provided URLs with real browser (Playwright)
 * 2. Report results
 */

import { execSync } from 'child_process';
import { chromium } from 'playwright';
import { existsSync, writeFileSync } from 'fs';
import { confirmDnsFailures, verifyUrl, TIMEOUT_RETRIES } from './lib/verify-url.js';
import { resolveBrowserMode } from './lib/browser-mode.js';
import { getCanonicalUrl, parseHtmltestFailures } from './lib/parse-htmltest.js';
import { bucketLinkResults, classifyLinkResult } from './lib/bucket-link-results.js';
import { createRetryBudget } from './lib/retry-budget.js';
import { resolveSiteUrl } from './lib/pdf-helpers.mjs';

const DIST_DIR = 'dist';

// Validate and collect URLs from command-line arguments
const manualUrls = [];
for (const arg of process.argv.slice(2)) {
  // Reject flags
  if (arg.startsWith('--') || arg.startsWith('-')) {
    console.error(`❌ Error: Invalid argument "${arg}"`);
    console.error('   Usage: node scripts/check-links.js <url> [<url> ...]');
    console.error('   Example: node scripts/check-links.js https://example.com\n');
    process.exit(1);
  }
  // Validate URL format
  if (!arg.match(/^https?:\/\//)) {
    console.error(`❌ Error: Invalid URL "${arg}"`);
    console.error('   URLs must start with http:// or https://\n');
    process.exit(1);
  }
  manualUrls.push(arg);
}
const isManualMode = manualUrls.length > 0;

// Resolve the host before the slow work, so a bad SITE_URL fails at once.
const siteHost = new URL(resolveSiteUrl()).hostname;

/**
 * Saves the links that didn't work, when LINK_RESULTS_FILE is set. A night with
 * no file reads as no evidence, while an empty list reads as every link having
 * loaded, so write one only when the run accounts for every htmltest failure.
 */
function writeLinkResults(links) {
  const file = process.env.LINK_RESULTS_FILE;
  if (!file) return;
  const checkedAt = new Date().toISOString();
  const data = { date: checkedAt.slice(0, 10), checkedAt, links };
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`📝 Saved ${links.length} link(s) that didn't work to ${file}\n`);
}

// Manual mode: skip htmltest, verify provided URLs directly
if (isManualMode) {
  console.log(`🔍 Manual URL verification mode (${manualUrls.length} URL${manualUrls.length === 1 ? '' : 's'})\n`);
} else {
  // Full site check mode: run htmltest first
  // Check if dist exists
  if (!existsSync(DIST_DIR)) {
    console.error('❌ Error: dist/ directory not found.');
    console.error('   Run "npm run build" first.\n');
    process.exit(1);
  }

  // Check if htmltest is installed
  try {
    execSync('htmltest --version', { stdio: 'ignore' });
  } catch {
    console.error('❌ Error: htmltest binary not found.');
    console.error('   Install htmltest first. See docs/link-checking.md for instructions.');
    console.error('   macOS: brew install htmltest');
    console.error('   Linux: https://github.com/wjdp/htmltest/releases\n');
    process.exit(1);
  }

  console.log('🔍 Starting automated two-tier link checking...\n');
  console.log('━'.repeat(60));
  console.log('TIER 1: htmltest (fast HTTP checks)');
  console.log('━'.repeat(60));
}

// Run htmltest and capture output (skip in manual mode)
let htmltestOutput = '';
let statusByUrl = new Map();
let failedUrls = [];
let nonNetworkFailures = [];
let pagesByUrl = new Map();

if (!isManualMode) {
  let htmltestPassed = false;
  try {
    htmltestOutput = execSync('htmltest', {
      encoding: 'utf-8',
      stdio: 'pipe'
    });
    htmltestPassed = true;
  } catch (error) {
    // Safely convert stdout/stderr to strings (defensive against buffers/undefined)
    const stdout = error && error.stdout != null
      ? (Buffer.isBuffer(error.stdout) ? error.stdout.toString('utf-8') : String(error.stdout))
      : '';
    const stderr = error && error.stderr != null
      ? (Buffer.isBuffer(error.stderr) ? error.stderr.toString('utf-8') : String(error.stderr))
      : '';
    htmltestOutput = stdout + stderr;
  }

  // Outside the try, so a failure to write the results file isn't mistaken for
  // an htmltest failure.
  if (htmltestPassed) {
    console.log('✅ All links passed htmltest!\n');
    writeLinkResults([]);
    process.exit(0);
  }

  console.log(htmltestOutput);

  // Extract failed URLs from htmltest output. Parsing lives in lib/parse-htmltest.js
  // so unit tests can cover it without running htmltest or launching a browser.
  const parsed = parseHtmltestFailures(htmltestOutput);
  statusByUrl = parsed.statusByUrl;
  failedUrls = parsed.failedUrls;
  nonNetworkFailures = parsed.nonNetworkFailures;
  pagesByUrl = parsed.pagesByUrl;

  const uniqueUrls = failedUrls.length;
  const skippedCount = parsed.skippedCount;

  if (skippedCount > 0) {
    console.log(`\nℹ️  Skipped ${skippedCount} duplicate URL(s) after canonicalization/deduplication\n`);
  }

  // Markup, accessibility, and internal-reference failures are not something a
  // browser can adjudicate: the referenced image may well answer 200 while the
  // alt attribute is still missing. They fail the build on their own, so tier 2
  // can never turn them into a pass.
  if (nonNetworkFailures.length > 0) {
    console.error(`\n❌ ${nonNetworkFailures.length} failure(s) that browser verification cannot excuse:`);
    console.error('━'.repeat(60));
    nonNetworkFailures.forEach(line => console.error(`  ${line}`));
    console.error('\n   These are markup, accessibility, or internal-reference errors.');
    console.error('   They fail the check regardless of the tier 2 results below.');
  }

  if (uniqueUrls === 0) {
    if (nonNetworkFailures.length > 0) {
      // Fully accounted for above: the fatal bucket explains every failure, so
      // there is nothing for the browser to adjudicate. Say so, rather than
      // implying unexplained errors.
      console.error('\n❌ All htmltest failures are non-network — nothing for tier 2 to verify.\n');
      writeLinkResults([]);
    } else {
      console.error('\n❌ htmltest reported errors, but no external URLs were found to verify.');
      console.error('   Failing check: please review the htmltest output above.\n');
    }
    process.exit(1);
  }

  console.log('\n' + '━'.repeat(60));
  console.log(`TIER 2: Browser verification (${uniqueUrls} unique URL${uniqueUrls === 1 ? '' : 's'})`);
  console.log('━'.repeat(60));
} else {
  // Manual mode: use provided URLs directly
  failedUrls = manualUrls;
  console.log('━'.repeat(60));
  console.log(`Verifying ${failedUrls.length} URL${failedUrls.length === 1 ? '' : 's'}`);
  console.log('━'.repeat(60));
}
// Browser mode:
// - Defaults to headed (better bot detection bypass)
// - PLAYWRIGHT_HEADED=true  -> force headed
// - PLAYWRIGHT_HEADED=false -> force headless
// - Otherwise auto-detect headless environments (CI, no display server on Linux)
const { headless } = resolveBrowserMode();

// HTTPS error handling: Defaults to strict TLS validation (catches cert issues)
// Set PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true to bypass (useful for bot-detection testing)
const ignoreHTTPSErrors = process.env.PLAYWRIGHT_IGNORE_HTTPS_ERRORS === 'true';

const urlDescription = isManualMode ? 'URLs' : 'failed URLs';
console.log(`Launching Chromium in ${headless ? 'headless' : 'headed'} mode to verify ${urlDescription}...\n`);
if (!headless) {
  console.log('⚠️  Browser windows will open during verification.\n');
}
if (ignoreHTTPSErrors) {
  console.log('⚠️  HTTPS certificate validation disabled (PLAYWRIGHT_IGNORE_HTTPS_ERRORS=true)\n');
}

// Run browser verification
const browser = await chromium.launch({ headless });
let results = [];
let firstDnsFailureAt = null;

// 10 retries bound the extra time at about 5 minutes (see retry-budget.js);
// past that, a URL that times out gets a single attempt. The second look at
// each DNS failure draws on the same budget.
const retryBudget = createRetryBudget({ total: 10, perUrl: TIMEOUT_RETRIES });
let retryBudgetReported = false;

/** Verifies one URL in a browser context of its own. */
async function verifyInBrowser(url, timeoutRetries) {
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ignoreHTTPSErrors
  });
  try {
    const page = await context.newPage();
    return await verifyUrl(page, url, { timeoutRetries });
  } finally {
    await context.close();
  }
}

const ICONS = { works: '✅', dead: '❌', unknown: '❔' };

function logResult(result) {
  const { outcome, reason } = classifyLinkResult(result, {
    htmltestStatus: statusByUrl.get(result.url),
    siteHost
  });
  console.log(`  ${ICONS[outcome]} ${reason}`);
  if (result.redirected) {
    console.log(`  → Redirects to: ${result.finalUrl}`);
  }
  if (result.error) {
    console.log(`  → ${result.error}`);
  }
  if (result.retryAfter) {
    console.log(`  → Retry-After: ${result.retryAfter}`);
  }
  if (result.loadTimedOut) {
    console.log('  → Page load timed out after the server answered; that status decides');
  }
}

try {
  for (const url of failedUrls) {
    console.log(`Checking: ${url}`);
    const retryAllowance = retryBudget.allowance();
    const result = await verifyInBrowser(url, retryAllowance);
    retryBudget.record(result.attempts - 1);
    results.push(result);

    if (result.errorKind === 'dns') {
      firstDnsFailureAt ??= Date.now();
      console.log('  ⏳ DNS failure; a second look follows');
      continue;
    }

    logResult(result);
    if (result.attempts > 1) {
      console.log(`  → Timed out on first try; ${result.attempts} attempts made`);
    }
    if (result.errorKind === 'timeout' && retryAllowance === 0) {
      console.log('  → Not retried: retry budget used up');
      if (!retryBudgetReported) {
        console.log(`  → All ${retryBudget.total} retries for this run are used; later timeouts get one attempt`);
        retryBudgetReported = true;
      }
    }
  }

  if (firstDnsFailureAt !== null) {
    const count = results.filter(r => r.errorKind === 'dns').length;
    console.log(`\nSecond look at ${count} DNS failure(s), at least a minute after the first one...`);
    const firstResults = results;
    results = await confirmDnsFailures({
      results,
      verify: url => verifyInBrowser(url, 0),
      retryBudget,
      firstDnsFailureAt
    });
    results.forEach((result, i) => {
      if (firstResults[i].errorKind !== 'dns') return;
      console.log(`Checking again: ${result.url}`);
      logResult(result);
    });
  }
} finally {
  await browser.close();
}

const { works, dead, unknown } = bucketLinkResults({ results, statusByUrl, siteHost, isManualMode });

if (!isManualMode) {
  writeLinkResults([...dead, ...unknown].map(r => ({
    url: getCanonicalUrl(r.url),
    outcome: r.outcome,
    reason: r.reason,
    pages: pagesByUrl.get(r.url) ?? []
  })));
}

// Generate report
console.log('\n' + '━'.repeat(60));
console.log('FINAL REPORT');
console.log('━'.repeat(60));

console.log('\n📊 Summary:');
console.log(`   ${isManualMode ? 'URLs checked' : 'Unique URLs from htmltest'}: ${failedUrls.length}`);
console.log(`   ✅ Works: ${works.length}`);
console.log(`   ❔ Couldn't tell: ${unknown.length}`);
console.log(`   ❌ Dead: ${dead.length}`);

/** "on /posts/x/ and 2 more pages", or nothing when no page is known. */
function describePages(url) {
  const pages = pagesByUrl.get(url) ?? [];
  if (pages.length === 0) return '';
  const more = pages.length - 1;
  const rest = more === 0 ? '' : ` and ${more} more page${more === 1 ? '' : 's'}`;
  return `on ${pages[0]}${rest}`;
}

function printSection(title, links) {
  if (links.length === 0) return;
  console.log(`\n${title}`);
  console.log('━'.repeat(60));
  links.forEach(r => {
    console.log(`  - ${r.url}${r.ignorable ? ' *' : ''}`);
    const detail = [r.reason, describePages(r.url)].filter(Boolean).join('; ');
    console.log(`    ${detail}`);
    if (r.redirected) {
      console.log(`    → Redirects to: ${r.finalUrl}`);
    }
  });
}

printSection('✅ Works — the page loaded in the browser, so these need no action:', works);
if (works.some(r => r.ignorable)) {
  console.log('\n  * If one of these fails htmltest on every run, you may add it to IgnoreURLs in');
  console.log('    .htmltest.yml to skip its browser check. The check passes without that.');
  console.log('    Tradeoff: IgnoreURLs skips both tiers, so the check won\'t notice if the link dies.');
  console.log('    Keep the list short, and revisit it periodically.');
}

printSection('❔ Couldn\'t tell — the check passes, but nothing proves these links work:', unknown);
if (unknown.length > 0) {
  console.log('\n  Open each link that your change adds, by hand. The quarterly maintenance issue');
  console.log('  lists any link that fails every night for a week.');
}

printSection('❌ Dead — these need a fix:', dead);
if (dead.length > 0) {
  console.log('\nSuggested actions:');
  console.log('  1. Check whether the content moved (try the Web Archive)');
  console.log('  2. Update the link to the new location');
  console.log('  3. Add an explanatory note if the page is permanently offline');
  console.log('  4. Remove the link if it no longer helps the reader');
}

console.log('\n' + '━'.repeat(60));

// Only dead links and non-network failures fail the check. Links the check
// couldn't tell about stay visible in the report.
if (dead.length > 0 || nonNetworkFailures.length > 0) {
  if (dead.length > 0) {
    console.log(`\n⚠️  ${dead.length} dead link(s) listed above`);
  }
  if (nonNetworkFailures.length > 0) {
    console.log(`⚠️  ${nonNetworkFailures.length} markup, accessibility, or internal-reference failure(s) listed above`);
  }
  console.log('');
  process.exit(1);
}

const unknownNote = unknown.length > 0
  ? ` The check couldn't tell about ${unknown.length} link(s); see above.`
  : '';
console.log(`\n✅ No dead links.${unknownNote}\n`);

process.exit(0);
