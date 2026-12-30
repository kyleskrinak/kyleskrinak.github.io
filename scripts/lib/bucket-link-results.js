/**
 * Sorts tier-2 browser results into three outcomes: works, dead, or unknown
 * ("couldn't tell").
 *
 * Kept free of I/O so unit tests can cover the logic that decides
 * check-links.js's exit code without htmltest or a browser.
 */

// Domains that require a sign-in. LinkedIn answers unauthenticated browsers
// with bot-detection errors, login walls, and 404s for live pages, so nothing
// short of a 2xx says anything about the link.
const AUTH_REQUIRED_DOMAINS = ['linkedin.com'];

export const isAuthRequiredDomain = url => {
  try {
    const { hostname } = new URL(url);
    return AUTH_REQUIRED_DOMAINS.some(d => hostname === d || hostname.endsWith('.' + d));
  } catch { return false; }
};

// The only statuses that say the resource is gone. Every other 4xx is about
// the request, not the link: 401/403 and 429 are gates, 405 is the method
// htmltest used, 408 is the server timing out, and 407/421/425 are proxy,
// routing, or timing problems. Listing the link-rot codes rather than the
// exceptions keeps an unlisted code from failing CI.
const LINK_ROT_STATUSES = new Set([404, 410]);

export const isLinkRotStatus = status => LINK_ROT_STATUSES.has(status);

const is2xx = status => typeof status === 'number' && status >= 200 && status <= 299;

const hostOf = url => {
  try { return new URL(url).hostname; } catch { return null; }
};

/**
 * Says what the browser saw, in words that stay the same from night to night:
 * link-history.mjs counts reasons to find a link's usual one.
 */
function describeBrowserResult(result) {
  const { status, error, errorKind } = result;
  if (errorKind === undefined) {
    if (status === 'NO_RESPONSE') return 'the browser got no response';
    const detail = result.maintenanceSignals?.length > 0 ? ' (maintenance page)' : '';
    return `the browser got a ${status}${detail}`;
  }
  const message = String(error ?? '');
  // Leave URLs out of the fallback text: the reason goes into a GitHub issue,
  // where some links post a cross-reference.
  const code = message.match(/net::ERR_\w+/)?.[0]
    ?? (message.split('\n')[0].replace(/https?:\/\/[^\s"']+/g, '[URL]').trim() || 'unknown error');
  switch (errorKind) {
    case 'timeout': return 'the browser timed out';
    case 'dns': return result.dnsConfirmed
      ? `DNS failure twice (${code})`
      : `DNS failure once, with no second look (${code})`;
    case 'tls': return `TLS or certificate error (${code})`;
    case 'invalid-url': return 'invalid URL';
    default: return `the browser failed to load it (${code})`;
  }
}

/**
 * Decides one link's outcome. The order of the checks settles the overlaps:
 * a browser 2xx beats everything, the site's own domain gets no excuse, a
 * sign-in domain never counts as dead, and an htmltest 404 or 410 beats an
 * inconclusive browser.
 *
 * @param {Object} result - verifyUrl result
 * @param {{ htmltestStatus?: number|null, siteHost: string }} context
 * @returns {{ outcome: 'works'|'dead'|'unknown', reason: string }}
 */
export function classifyLinkResult(result, { htmltestStatus, siteHost }) {
  const seen = describeBrowserResult(result);

  if (is2xx(result.status)) return { outcome: 'works', reason: seen };

  // A redirect can land on the site too, so check both ends.
  if (hostOf(result.url) === siteHost || hostOf(result.finalUrl) === siteHost) {
    return { outcome: 'dead', reason: `on this site's own domain; ${seen}` };
  }

  // Judge by the effective URL, because a redirect can land on a sign-in domain.
  if (isAuthRequiredDomain(result.finalUrl || result.url)) {
    return { outcome: 'unknown', reason: `sign-in domain; ${seen}` };
  }

  const isDead = isLinkRotStatus(result.status)
    || result.dnsConfirmed === true
    || result.errorKind === 'tls'
    || result.errorKind === 'invalid-url';
  if (isDead) return { outcome: 'dead', reason: seen };

  if (isLinkRotStatus(htmltestStatus)) {
    return { outcome: 'dead', reason: `htmltest got a ${htmltestStatus}; ${seen}` };
  }

  return { outcome: 'unknown', reason: seen };
}

/**
 * @param {Object} args
 * @param {Object[]} args.results - verifyUrl results
 * @param {Map<string, number|null>} args.statusByUrl - htmltest status per URL
 * @param {string} args.siteHost - the site's own hostname
 * @param {boolean} args.isManualMode - no htmltest statuses exist in manual mode
 * @returns {{ works: Object[], dead: Object[], unknown: Object[] }} each result,
 *   with its `outcome`, its `reason`, and `ignorable`
 */
export function bucketLinkResults({ results, statusByUrl, siteHost, isManualMode }) {
  // A missing host would turn off the own-domain rule without a sign of it.
  if (!siteHost) throw new Error('bucketLinkResults needs the site host');

  const buckets = { works: [], dead: [], unknown: [] };
  for (const result of results) {
    const htmltestStatus = statusByUrl.get(result.url);
    const { outcome, reason } = classifyLinkResult(result, { htmltestStatus, siteHost });
    // A link that works in the browser may go in IgnoreURLs when htmltest got
    // an explicit status. The exceptions: 403 and 999 are policy blocks, no
    // status means a TLS or connection error worth a look, and the ignore
    // policy keeps sign-in domains out.
    const ignorable = outcome === 'works'
      && !isManualMode
      && typeof htmltestStatus === 'number'
      && htmltestStatus !== 403
      && htmltestStatus !== 999
      && !isAuthRequiredDomain(result.finalUrl || result.url);
    buckets[outcome].push({ ...result, outcome, reason, ignorable });
  }
  return buckets;
}
