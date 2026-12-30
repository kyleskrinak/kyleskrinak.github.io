/**
 * Shared URL verification logic using Playwright
 *
 * Used by check-links.js for both automated (htmltest + browser) and manual (browser-only) modes.
 * This module reports what happened. bucket-link-results.js decides what it means.
 */

/** Navigation failures that mean the host never answered in time. */
const TIMEOUT_ERROR_PATTERNS = [
  /Timeout \d+ms exceeded/,   // Playwright's own navigation timeout
  /net::ERR_TIMED_OUT\b/,
  /net::ERR_CONNECTION_TIMED_OUT\b/
];

export function isTimeoutError(error) {
  if (!error) return false;
  if (error.name === 'TimeoutError') return true;
  const message = String(error.message ?? '');
  return TIMEOUT_ERROR_PATTERNS.some(pattern => pattern.test(message));
}

/**
 * Names the kinds of thrown error that classification treats differently.
 * @param {Error} error
 * @returns {'timeout'|'dns'|'tls'|'invalid-url'|'other'}
 */
function errorKindOf(error) {
  if (isTimeoutError(error)) return 'timeout';
  const message = String(error?.message ?? '');
  if (/net::ERR_NAME_NOT_RESOLVED\b/.test(message)) return 'dns';
  if (/net::ERR_(?:CERT|SSL)_/.test(message)) return 'tls';
  if (/net::ERR_INVALID_URL\b|Cannot navigate to invalid URL/.test(message)) return 'invalid-url';
  return 'other';
}

const NAVIGATION_TIMEOUT_MS = 30000;

// One retry separates a one-off stall (issue #412) from a host that never
// answers, at the cost of another 30s only for URLs that time out.
export const TIMEOUT_RETRIES = 1;

// How long after a URL's DNS failure its second look waits. A resolver
// hiccup passes in that time; a dead domain doesn't come back.
export const DNS_RECHECK_DELAY_MS = 60000;

const isRedirectStatus = status => status >= 300 && status <= 399;

/**
 * Verify a URL by navigating to it with a real browser
 * @param {import('playwright').Page} page - Playwright page instance
 * @param {string} url - URL to verify
 * @param {{ timeoutRetries?: number }} [options]
 * @returns {Promise<Object>} What happened: `status` (a number, 'NO_RESPONSE'
 *   when the browser got no response object, or undefined after a thrown
 *   error), `error` and `errorKind` after a thrown error, `dnsFailedAt` (a time
 *   in ms) after a DNS failure, `finalUrl`, and `attempts`, which counts
 *   navigations
 */
export async function verifyUrl(page, url, { timeoutRetries = TIMEOUT_RETRIES } = {}) {
  let result;
  for (let attempt = 1; attempt <= timeoutRetries + 1; attempt++) {
    result = await attemptVerify(page, url);
    result.attempts = attempt;
    if (result.errorKind !== 'timeout') break;
  }
  return result;
}

/**
 * Checks each DNS failure once more, because a resolver hiccup gives a live
 * site the same error as a dead domain. Each second look waits out the delay
 * from that URL's own failure. A second DNS failure sets
 * `dnsConfirmed`; any other answer replaces the first result. Each second look
 * draws one retry from the budget. A failure that gets no second look keeps
 * its first result, with no `dnsConfirmed`.
 *
 * @param {Object} args
 * @param {Object[]} args.results - verifyUrl results
 * @param {(url: string) => Promise<Object>} args.verify - makes one attempt
 * @param {{ remaining: number, record: (n: number) => void }} args.retryBudget
 * @param {() => number} [args.now]
 * @param {(ms: number) => Promise<void>} [args.sleep]
 * @returns {Promise<Object[]>} the results, in the same order
 */
export async function confirmDnsFailures({
  results,
  verify,
  retryBudget,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
}) {
  const checked = [];
  for (const result of results) {
    if (result.errorKind !== 'dns' || retryBudget.remaining === 0) {
      checked.push(result);
      continue;
    }
    if (!Number.isFinite(result.dnsFailedAt)) {
      throw new Error(`DNS failure without a dnsFailedAt time: ${result.url}`);
    }
    retryBudget.record(1);
    const wait = result.dnsFailedAt + DNS_RECHECK_DELAY_MS - now();
    if (wait > 0) await sleep(wait);
    const second = await verify(result.url);
    checked.push({
      ...second,
      attempts: result.attempts + second.attempts,
      ...(second.errorKind === 'dns' && { dnsConfirmed: true })
    });
  }
  return checked;
}

async function attemptVerify(page, url) {
  // waitUntil 'load' also waits on every subresource, so one hanging tracker
  // script makes goto() throw a timeout after the server has already sent the
  // document, 200 or 404. Keep the main frame's last navigation response so
  // that status still decides the outcome; only a host that never sent the
  // document counts as timed out. A 3xx as the last response means the
  // redirect target never answered, which is a real timeout.
  let documentResponse = null;
  const onResponse = response => {
    try {
      if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) {
        documentResponse = response;
      }
    } catch {
      // Frame detached mid-navigation; nothing to record.
    }
  };
  page.on('response', onResponse);

  try {
    let response;
    let loadTimedOut = false;
    try {
      response = await page.goto(url, {
        waitUntil: 'load',
        timeout: NAVIGATION_TIMEOUT_MS
      });
    } catch (error) {
      const answered = documentResponse && !isRedirectStatus(documentResponse.status());
      if (!(isTimeoutError(error) && answered)) throw error;
      response = documentResponse;
      loadTimedOut = true;
    }

    const status = response ? response.status() : 'NO_RESPONSE';
    const headers = response ? response.headers() : {};
    const retryAfter = headers['retry-after'];

    const maintenanceSignals = [];
    if (status === 503) {
      // Tells a declared maintenance window from generic overload. It only
      // enriches the report. Retry-After stays corroborating evidence: servers
      // also send it for overload and abuse mitigation, so it is never a
      // primary signal.
      let pageHtml = '';
      try {
        pageHtml = (await page.content()).toLowerCase();
      } catch {
        // Content unavailable (frame detached, navigation raced). The status
        // already says enough; markers are optional detail.
      }
      const maintenanceMarkers = [
        'scheduled maintenance',
        'under maintenance',
        'maintenance mode'
      ];

      if (maintenanceMarkers.some(marker => pageHtml.includes(marker))) {
        maintenanceSignals.push('maintenance page content');
        if (retryAfter) {
          maintenanceSignals.push(`Retry-After: ${retryAfter}`);
        }
      }
    }

    return {
      url,
      status,
      finalUrl: page.url(),
      redirected: page.url() !== url,
      loadTimedOut,
      retryAfter,
      maintenanceSignals
    };
  } catch (error) {
    // Capture the last URL Playwright navigated to before the error, so
    // redirect-aware classification (e.g. isAuthRequiredDomain) works even when
    // page.goto() throws mid-redirect. Fall back to the original url if
    // Playwright hasn't navigated yet (page.url() returns 'about:blank').
    const currentUrl = page.url();
    const finalUrl = (currentUrl && currentUrl !== 'about:blank') ? currentUrl : url;
    const errorKind = errorKindOf(error);
    return {
      url,
      finalUrl,
      redirected: finalUrl !== url,
      error: error.message,
      errorKind,
      ...(errorKind === 'dns' && { dnsFailedAt: Date.now() }),
      loadTimedOut: false,
      maintenanceSignals: []
    };
  } finally {
    page.off('response', onResponse);
  }
}
