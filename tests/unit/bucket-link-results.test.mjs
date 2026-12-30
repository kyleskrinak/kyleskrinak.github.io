import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  bucketLinkResults,
  classifyLinkResult,
  isAuthRequiredDomain,
} from "../../scripts/lib/bucket-link-results.js";
import { parseHtmltestFailures } from "../../scripts/lib/parse-htmltest.js";

const SITE_HOST = "site.example";
const URL_A = "https://a.example/";

// Minimal verifyUrl-shaped results; only the fields classification reads.
const answered = (status, url = URL_A) => ({ url, status, maintenanceSignals: [] });
const threw = (errorKind, error, url = URL_A) => ({ url, errorKind, error, maintenanceSignals: [] });
const timedOut = (url = URL_A) => threw("timeout", "page.goto: Timeout 30000ms exceeded.", url);
const dnsFailure = (url = URL_A) => threw("dns", `net::ERR_NAME_NOT_RESOLVED at ${url}`, url);
const refused = (url = URL_A) => threw("other", `net::ERR_CONNECTION_REFUSED at ${url}`, url);

const classify = (result, htmltestStatus) =>
  classifyLinkResult(result, { htmltestStatus, siteHost: SITE_HOST });
const outcomeOf = (result, htmltestStatus) => classify(result, htmltestStatus).outcome;

const bucket = (results, statuses = {}, isManualMode = false) =>
  bucketLinkResults({
    results,
    statusByUrl: new Map(Object.entries(statuses)),
    siteHost: SITE_HOST,
    isManualMode,
  });
const urls = list => list.map(r => r.url);

describe("classifyLinkResult", () => {
  it("says a 2xx works, whatever htmltest got", () => {
    for (const status of [200, 201, 204, 299]) {
      for (const htmltestStatus of [undefined, null, 403, 404, 410, 503]) {
        assert.equal(outcomeOf(answered(status), htmltestStatus), "works");
      }
    }
  });

  it("says a 404, a 410, a TLS error, and an invalid URL are dead", () => {
    assert.equal(outcomeOf(answered(404)), "dead");
    assert.equal(outcomeOf(answered(410)), "dead");
    assert.equal(outcomeOf(threw("tls", "net::ERR_CERT_DATE_INVALID at x")), "dead");
    assert.equal(outcomeOf(threw("invalid-url", "Cannot navigate to invalid URL")), "dead");
  });

  it("can't tell from any other status", () => {
    for (const status of [304, 400, 401, 403, 405, 408, 429, 451, 500, 503, 599, 999, "NO_RESPONSE"]) {
      assert.equal(outcomeOf(answered(status)), "unknown", `status ${status}`);
    }
  });

  it("can't tell from a timeout, a refused connection, or an unknown error", () => {
    assert.equal(outcomeOf(timedOut()), "unknown");
    assert.equal(outcomeOf(refused()), "unknown");
    assert.equal(outcomeOf(threw("other", "something new")), "unknown");
  });

  it("calls a DNS failure dead only when it happened twice", () => {
    assert.deepEqual(classify(dnsFailure()), {
      outcome: "unknown",
      reason: "DNS failure once, with no second look (net::ERR_NAME_NOT_RESOLVED)",
    });
    assert.deepEqual(classify({ ...dnsFailure(), dnsConfirmed: true }), {
      outcome: "dead",
      reason: "DNS failure twice (net::ERR_NAME_NOT_RESOLVED)",
    });
  });

  it("gives the site's own domain no excuse", () => {
    const own = `https://${SITE_HOST}/x/`;
    for (const result of [answered(503, own), answered(403, own), timedOut(own), dnsFailure(own), refused(own)]) {
      const { outcome, reason } = classify(result);
      assert.equal(outcome, "dead", reason);
      assert.match(reason, /^on this site's own domain; /);
    }
    assert.equal(outcomeOf(answered(200, own)), "works");
    assert.equal(outcomeOf(answered(503, `https://www.${SITE_HOST}.other.example/`)), "unknown");
  });

  it("gives a redirect to the site's own domain no excuse", () => {
    const landed = result => ({ ...result, finalUrl: `https://${SITE_HOST}/x/` });
    for (const result of [answered(403), answered(503), timedOut(), refused()]) {
      const { outcome, reason } = classify(landed(result));
      assert.equal(outcome, "dead", reason);
      assert.match(reason, /^on this site's own domain; /);
    }
    assert.equal(outcomeOf(landed(answered(200))), "works");
  });

  it("never calls a sign-in domain dead, by redirect target too", () => {
    const direct = answered(404, "https://www.linkedin.com/in/someone");
    const redirected = { ...answered(404, "https://lnkd.in/x"), finalUrl: "https://www.linkedin.com/login" };
    for (const result of [direct, redirected]) {
      assert.deepEqual(classify(result, 404), {
        outcome: "unknown",
        reason: "sign-in domain; the browser got a 404",
      });
    }
  });

  it("takes an htmltest 404 or 410 over a browser that couldn't tell", () => {
    for (const status of [404, 410]) {
      for (const result of [timedOut(), answered(403), answered(503), refused()]) {
        const { outcome, reason } = classify(result, status);
        assert.equal(outcome, "dead", reason);
        assert.ok(reason.startsWith(`htmltest got a ${status}; `), reason);
      }
    }
    for (const status of [undefined, null, 400, 403, 405, 429, 500, 999]) {
      assert.equal(outcomeOf(timedOut(), status), "unknown", `htmltest ${status}`);
    }
  });

  it("notes a maintenance page in the reason", () => {
    const result = { ...answered(503), maintenanceSignals: ["maintenance page content"] };
    assert.equal(classify(result).reason, "the browser got a 503 (maintenance page)");
  });

  it("keeps URLs out of a reason", () => {
    const { reason } = classify(threw("other", "odd failure at https://github.com/a/b/issues/1\nCall log"));
    assert.equal(reason, "the browser failed to load it (odd failure at [URL])");
  });
});

describe("bucketLinkResults", () => {
  it("puts every result in exactly one bucket", () => {
    const b = bucket([
      answered(200, "https://works.example/"),
      answered(404, "https://dead.example/"),
      answered(403, "https://gate.example/"),
    ]);
    assert.deepEqual(urls(b.works), ["https://works.example/"]);
    assert.deepEqual(urls(b.dead), ["https://dead.example/"]);
    assert.deepEqual(urls(b.unknown), ["https://gate.example/"]);
  });

  it("throws without the site host, rather than drop the own-domain rule", () => {
    assert.throws(
      () => bucketLinkResults({ results: [], statusByUrl: new Map(), isManualMode: false }),
      /site host/
    );
  });

  it("marks a link ignorable only when it works and htmltest got a non-policy status", () => {
    const linkedin = "https://www.linkedin.com/in/x";
    const cases = [
      [answered(200), 405, true],
      [answered(200), 403, false],
      [answered(200), 999, false],
      [answered(200), null, false],
      [answered(200, linkedin), 405, false],
      [answered(403), 405, false],
    ];
    for (const [result, htmltestStatus, expected] of cases) {
      const b = bucket([result], { [result.url]: htmltestStatus });
      const [entry] = [...b.works, ...b.dead, ...b.unknown];
      assert.equal(entry.ignorable, expected, `${result.url} htmltest ${htmltestStatus}`);
    }
    assert.equal(bucket([answered(200)], { [URL_A]: 405 }, true).works[0].ignorable, false, "manual mode");
  });
});

describe("parser to bucketing", () => {
  // The path check-links.js takes: parse htmltest output, look up the
  // representative URL's status, bucket a browser timeout.
  const run = output => {
    const { failedUrls, statusByUrl } = parseHtmltestFailures(output);
    return bucket(failedUrls.map(url => timedOut(url)), Object.fromEntries(statusByUrl));
  };

  it("fails a timed-out URL when any repeated diagnostic was a 404 or 410, in either order", () => {
    const url = "https://gone.example/x";
    for (const [first, second] of [[403, 404], [404, 403], [503, 410], [410, 503]]) {
      const b = run(
        `  Non-OK status: ${first} --- a/index.html --> ${url}\n` +
        `  Non-OK status: ${second} --- b/index.html --> ${url}\n`
      );
      assert.deepEqual(urls(b.dead), [url], `${first} then ${second}`);
    }
  });

  it("fails a timed-out share URL when another member of its group saw a 404", () => {
    for (const order of [["403", "404"], ["404", "403"]]) {
      const b = run(order.map(s => `  Non-OK status: ${s} --- ${s}/index.html --> https://wa.me/?text=${s}\n`).join(""));
      assert.equal(b.dead.length, 1, `order ${order.join(" then ")}`);
    }
  });

  it("can't tell about a timed-out URL when no diagnostic was a 404 or 410", () => {
    const url = "https://slow.example/x";
    const b = run(
      `  Non-OK status: 403 --- a/index.html --> ${url}\n` +
      `  Non-OK status: 503 --- b/index.html --> ${url}\n`
    );
    assert.deepEqual(urls(b.unknown), [url]);
    assert.deepEqual(b.dead, []);
  });
});

describe("isAuthRequiredDomain", () => {
  it("matches the domain and its subdomains only", () => {
    assert.equal(isAuthRequiredDomain("https://linkedin.com/x"), true);
    assert.equal(isAuthRequiredDomain("https://www.linkedin.com/x"), true);
    assert.equal(isAuthRequiredDomain("https://notlinkedin.com/x"), false);
    assert.equal(isAuthRequiredDomain("not a url"), false);
  });
});
