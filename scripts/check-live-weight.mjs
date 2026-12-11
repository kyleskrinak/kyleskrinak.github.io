#!/usr/bin/env node
/**
 * Live page weight monitor.
 *
 * Loads the live homepage in a browser and sums the uncompressed (decoded)
 * bytes of every request the page actually makes on a cold load —
 * first-party assets AND third-party resources (analytics, tag managers,
 * etc.) that only exist once the page executes client-side JS. The budget
 * borrows the round 512 KiB figure that the 512KB Club popularized; the
 * club's own FAQ names DebugBear's Page Size Checker
 * (debugbear.com/test/page-size-checker) as the tool to verify against,
 * and its "Full Size" column (uncompressed) is the metric that matches the
 * club's stated rule — its default "Size" column shows transfer bytes and
 * reads much lower. This script gates on decoded bytes to match that Full
 * Size figure, and it reports transfer (compressed) bytes beside them.
 *
 * Playwright's Chromium — headless or headed — does not organically fetch
 * favicon/manifest-icon links the way DebugBear's own test does. A test
 * run in each mode showed it: neither requested favicon.ico,
 * apple-touch-icon.png, site.webmanifest, or the manifest's icon files
 * during a real cold load of this site. Rather than depend on unreliable
 * browser-internal heuristics to coax those fetches,
 * collectDeclaredIconResources() fetches favicon.ico, the manifest file,
 * and only the smallest manifest icon. A side-by-side comparison showed
 * that DebugBear's own real-browser test captured those three for this
 * site, and no other declared icon variant (apple-touch-icon, alternate
 * favicon sizes, and every other manifest size), since real page loads
 * don't fetch them.
 *
 * Unlike scripts/check-size.mjs, which no longer exists, this is NOT
 * a build-time gate — it can only run against the live site, so it's a
 * nightly, non-blocking monitor (see .github/workflows/weightwatch.yml).
 * The workflow opens a tracking issue when the site drifts over budget,
 * and another when it can't reach production (exit code 3 below).
 *
 * Known limitation: the script attaches its CDP Network session to the
 * main page target only. Site-isolated cross-origin iframes (OOPIFs) and
 * service or dedicated workers run on separate targets, and the script
 * doesn't count their requests. Current third-party load (GTM, Cloudflare
 * Insights) executes in the main frame, so the gap should stay small.
 *
 * Usage:
 *   node scripts/check-live-weight.mjs [--url=<url>] [--budget=<bytes>]
 *
 * Exit codes:
 *   0 = within budget.
 *   1 = over budget.
 *   2 = script fault: a bad --url or --budget value, a browser fault such as
 *       a crashed page or an aborted navigation, a page that answers but
 *       doesn't reach its load event within 30 seconds, or any other
 *       uncaught error.
 *   3 = unreachable: the request fails (DNS, connection, TLS, or no answer
 *       within 30 seconds), or the final response, after redirects, isn't a
 *       2xx.
 */

import { chromium, errors } from '@playwright/test';

const DEFAULT_URL = 'https://kyle.skrinak.com/';
const DEFAULT_BUDGET_BYTES = 512 * 1024; // 512 KiB — 512KB Club threshold

const EXIT_FAULT = 2;
const EXIT_UNREACHABLE = 3;

// collectRequests() throws this when the request for the page fails or its
// final response isn't a 2xx; main() maps it to EXIT_UNREACHABLE.
class UnreachableError extends Error {}

function fail(message) {
  console.error(`❌ ${message}`);
  process.exit(EXIT_FAULT);
}

function parseArg(argv, prefix) {
  const arg = argv.find(a => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : null;
}

// Checks --url up front, so a malformed value or a scheme other than http or
// https exits as a script fault and never reaches the navigation, where it
// would read as an outage.
function parseUrl(argv) {
  const raw = parseArg(argv, '--url=');
  if (raw === null) return DEFAULT_URL;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail(`Invalid --url value: ${raw} (expected an absolute URL)`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    fail(`Invalid --url value: ${raw} (expected an http or https URL)`);
  }
  return parsed.href;
}

function parseBudget(argv) {
  const raw = parseArg(argv, '--budget=');
  if (raw === null) return DEFAULT_BUDGET_BYTES;
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail(`Invalid --budget value: ${raw} (expected a positive integer of bytes)`);
  }
  return value;
}

function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function errorMessage(err) {
  return err instanceof Error ? err.message : String(err);
}

// Chromium reports a request that fails on the network as net::ERR_<name>:
// DNS, connection, TLS, and HTTP protocol failures all take that form, and
// goto() throws a TimeoutError when no response arrives in time. Both mean
// production didn't answer. net::ERR_ABORTED means the browser dropped the
// navigation itself, as it does for a download or a 204 response, and a
// crashed or closed page throws an error of its own; neither shows an outage.
function isNetworkFailure(err) {
  if (err instanceof errors.TimeoutError) return true;
  return /net::ERR_(?!ABORTED\b)[A-Z0-9_]+/.test(errorMessage(err));
}

// This function collects what DebugBear's real-browser Page Size Checker
// captured for this site, as a side-by-side comparison showed: favicon.ico,
// the manifest file itself, and only the smallest manifest icon — not every
// declared variant. Real browsers pick one "best" icon per purpose rather
// than fetching apple-touch-icon.png, alternate favicon sizes, or every
// manifest icon size; counting all of them (an earlier version of this
// function) overshoots what any real page load actually costs.
//
// The measurement fetch below lets the server negotiate its normal
// encoding (gzip/br) rather than forcing identity, so Content-Length
// reflects the real transfer size — forcing identity would make transfer
// size equal decoded size for these entries, which isn't representative
// (matters for site.webmanifest; negligible for image formats that already
// compress their data, like the favicon and icon files). fetch()'s own
// arrayBuffer() still transparently decompresses the body, so the decoded
// byte count is exact regardless of what encoding the server chose.
async function collectDeclaredIconResources(page, alreadyCapturedUrls) {
  const manifestUrl = await page.evaluate(() => {
    const link = document.querySelector('link[rel="manifest"]');
    return link?.href ?? null;
  });

  const candidateUrls = new Set();
  candidateUrls.add(new URL('/favicon.ico', page.url()).href);
  if (manifestUrl) candidateUrls.add(manifestUrl);

  if (manifestUrl) {
    try {
      const res = await fetch(manifestUrl, { headers: { 'Accept-Encoding': 'identity' } });
      const manifest = await res.json();
      // Only consider entries with an explicit purpose ("any"/"maskable") —
      // real PWA icon candidates — not a bare favicon-fallback entry with no
      // purpose field (this manifest lists one at 96x96 that real browsers
      // don't treat as an installable icon). Pick the smallest of those,
      // matching the one icon DebugBear's real-browser test fetched.
      const installableIcons = (manifest.icons ?? []).filter(icon => icon.purpose);
      const smallest = installableIcons.reduce((min, icon) => {
        const width = Number.parseInt(icon.sizes?.split('x')[0], 10) || Infinity;
        const minWidth = min ? Number.parseInt(min.sizes?.split('x')[0], 10) || Infinity : Infinity;
        return width < minWidth ? icon : min;
      }, null);
      if (smallest?.src) candidateUrls.add(new URL(smallest.src, manifestUrl).href);
    } catch {
      // Manifest fetch/parse failure shouldn't block the rest of the report.
    }
  }

  const results = [];
  for (const candidateUrl of candidateUrls) {
    if (alreadyCapturedUrls.has(candidateUrl)) continue;
    try {
      const res = await fetch(candidateUrl);
      if (!res.ok) continue; // e.g. no favicon.ico at this path
      const buffer = await res.arrayBuffer();
      const contentLength = Number(res.headers.get('content-length'));
      const transferBytes =
        Number.isSafeInteger(contentLength) && contentLength > 0 ? contentLength : buffer.byteLength;
      const type =
        candidateUrl === manifestUrl
          ? 'Manifest (declared, not organically fetched)'
          : 'Icon (declared, not organically fetched)';
      results.push({
        url: candidateUrl,
        type,
        bytes: buffer.byteLength,
        transferBytes,
      });
    } catch {
      // Unreachable resource shouldn't crash the whole report.
    }
  }
  return results;
}

// Uses the CDP Network domain directly (not response.headers()['content-length'],
// which is frequently absent over HTTP/2 or chunked transfer-encoding). Network.dataReceived
// accumulates decoded (uncompressed) body bytes per request; Network.loadingFinished reports
// encodedDataLength, the transfer (compressed) bytes that actually crossed the wire.
async function collectRequests(url) {
  const browser = await chromium.launch();
  const requestMeta = new Map(); // requestId -> { url, type }
  const decodedBytesByRequestId = new Map();
  const transferBytesByRequestId = new Map();
  const finishedRequestIds = new Set();

  try {
    const page = await browser.newPage();
    const client = await page.context().newCDPSession(page);
    await client.send('Network.enable');

    client.on('Network.requestWillBeSent', event => {
      requestMeta.set(event.requestId, {
        url: event.request.url,
        type: event.type ?? 'other',
      });
    });
    client.on('Network.dataReceived', event => {
      const prevDecoded = decodedBytesByRequestId.get(event.requestId) ?? 0;
      decodedBytesByRequestId.set(event.requestId, prevDecoded + (event.dataLength ?? 0));
      const prevTransfer = transferBytesByRequestId.get(event.requestId) ?? 0;
      transferBytesByRequestId.set(event.requestId, prevTransfer + (event.encodedDataLength ?? 0));
    });
    client.on('Network.loadingFinished', event => {
      // Final authoritative total, overwriting the running dataReceived accumulation.
      transferBytesByRequestId.set(event.requestId, event.encodedDataLength ?? 0);
      finishedRequestIds.add(event.requestId);
    });

    // goto() resolves at commit with the final response after redirects, so
    // the script can tell an outage (no response, or a status outside 2xx)
    // from a page that answers but never finishes loading. goto() doesn't
    // throw on an HTTP error status, so the status check covers that case.
    let response;
    try {
      response = await page.goto(url, { waitUntil: 'commit', timeout: 30_000 });
    } catch (err) {
      if (isNetworkFailure(err)) throw new UnreachableError(errorMessage(err));
      throw err;
    }
    // goto() returns null only for about:blank or a hash change on the page
    // it already shows. A fresh page that opens an http or https URL is
    // neither, so a null response means a script fault, not an outage.
    if (!response) throw new Error(`page.goto() returned no response for ${url}`);
    const status = response.status();
    if (status < 200 || status > 299) {
      // HTTP/2 responses carry no reason phrase, so statusText() can be empty.
      const reason = response.statusText() ? ` ${response.statusText()}` : '';
      throw new UnreachableError(`HTTP ${status}${reason} from ${response.url()}`);
    }
    await page.waitForLoadState('load', { timeout: 30_000 });
    // Late-firing analytics/tag-manager beacons can land after load.
    await page.waitForTimeout(5_000);

    const entries = [];
    for (const [requestId, meta] of requestMeta) {
      const bytes = decodedBytesByRequestId.get(requestId) ?? 0;
      const finished = finishedRequestIds.has(requestId);
      // Count partial bytes of requests still in flight (or failed) at
      // measurement end; skip only requests that received no data at all.
      if (!finished && bytes === 0) continue;
      entries.push({
        url: meta.url,
        type: meta.type,
        bytes,
        transferBytes: transferBytesByRequestId.get(requestId) ?? 0,
      });
    }

    const capturedUrls = new Set(entries.map(e => e.url));
    entries.push(...(await collectDeclaredIconResources(page, capturedUrls)));

    return entries;
  } finally {
    await browser.close();
  }
}

function aggregateByUrl(entries) {
  const byUrl = new Map();
  for (const entry of entries) {
    const existing = byUrl.get(entry.url);
    if (existing) {
      existing.bytes += entry.bytes;
      existing.transferBytes += entry.transferBytes;
      existing.count += 1;
    } else {
      byUrl.set(entry.url, { ...entry, count: 1 });
    }
  }
  return [...byUrl.values()];
}

async function main() {
  const argv = process.argv.slice(2);
  const url = parseUrl(argv);
  const budget = parseBudget(argv);

  let entries;
  try {
    entries = await collectRequests(url);
  } catch (err) {
    if (err instanceof UnreachableError) {
      console.error(`❌ Unreachable: ${url}: ${err.message}`);
      process.exit(EXIT_UNREACHABLE);
    }
    fail(`Failed to load ${url}: ${errorMessage(err)}`);
  }

  const aggregated = aggregateByUrl(entries);
  aggregated.sort((a, b) => b.bytes - a.bytes);

  const total = aggregated.reduce((sum, e) => sum + e.bytes, 0);
  const transferTotal = aggregated.reduce((sum, e) => sum + e.transferBytes, 0);

  console.log(`Live page weight (cold load of ${url}):\n`);
  for (const { url: reqUrl, type, bytes, transferBytes, count } of aggregated) {
    const suffix = count > 1 ? ` ×${count}` : '';
    console.log(
      `  ${formatKiB(bytes).padStart(10)} uncompressed  ${formatKiB(transferBytes).padStart(10)} transfer  [${type}] ${reqUrl}${suffix}`
    );
  }
  console.log(`\n  Total (uncompressed): ${formatKiB(total)} (${total} bytes)`);
  console.log(`  Total (transfer):     ${formatKiB(transferTotal)} (${transferTotal} bytes)`);
  console.log(`  Budget:               ${formatKiB(budget)} (${budget} bytes)`);

  if (total > budget) {
    console.error(`\n❌ Over budget by ${formatKiB(total - budget)}.`);
    process.exit(1);
  }
  console.log(`\n✅ Within budget (${formatKiB(budget - total)} headroom).`);
}

main().catch(err => fail(errorMessage(err)));
