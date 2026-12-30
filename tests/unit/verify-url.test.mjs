import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  DNS_RECHECK_DELAY_MS,
  confirmDnsFailures,
  verifyUrl,
} from "../../scripts/lib/verify-url.js";

/**
 * verifyUrl only touches page.goto(), page.content() and page.url(), so a stub
 * covers the logic without launching Chromium. That keeps these
 * tests runnable in unit-tests.yml, which does not install Playwright browsers,
 * and lets us exercise paths a real browser makes hard to reach on demand —
 * a null response, a thrown navigation, a content() call that fails.
 */
const MAIN_FRAME = { name: "main" };
const CHILD_FRAME = { name: "iframe" };

function makeResponse(status, headers = {}, frame = MAIN_FRAME) {
  return {
    status: () => status,
    ok: () => typeof status === "number" && status >= 200 && status <= 299,
    headers: () => headers,
    frame: () => frame,
    request: () => ({ isNavigationRequest: () => true }),
  };
}

/**
 * gotoError throws on the first `failTimes` navigations (all of them by
 * default), then navigates normally. documentResponses are emitted as
 * `response` events before the throw, modelling a server that sent the
 * document while the load event never fired.
 */
function makePage({
  status,
  headers = {},
  body = "",
  finalUrl,
  gotoError,
  failTimes = Infinity,
  documentResponses = [],
  contentError,
  nullResponse = false,
} = {}) {
  let current = "about:blank";
  let listeners = [];
  let calls = 0;
  return {
    get gotoCalls() {
      return calls;
    },
    get listenerCount() {
      return listeners.length;
    },
    on(event, fn) {
      if (event === "response") listeners.push(fn);
    },
    off(event, fn) {
      listeners = listeners.filter(l => l !== fn);
    },
    mainFrame: () => MAIN_FRAME,
    async goto(url) {
      calls += 1;
      if (gotoError && calls <= failTimes) {
        for (const response of documentResponses) listeners.forEach(fn => fn(response));
        // A real browser leaves page.url() at about:blank when navigation fails
        // before anything commits, which is the case verifyUrl's fallback exists
        // for. Only an explicit finalUrl models a failure part-way through a
        // redirect chain, where the last URL navigated to does survive. Assigning
        // `current` unconditionally here would make the fallback test pass
        // through the wrong branch.
        if (finalUrl) current = finalUrl;
        throw new Error(gotoError);
      }
      current = finalUrl ?? url;
      if (nullResponse) return null;
      return makeResponse(status, headers);
    },
    async content() {
      if (contentError) throw new Error(contentError);
      return body;
    },
    url: () => current,
  };
}

describe("verifyUrl statuses", () => {
  it("reports the status with no error for any answered request", async () => {
    for (const status of [200, 204, 304, 400, 403, 404, 410, 429, 451, 500, 503, 999]) {
      const r = await verifyUrl(makePage({ status }), "https://example.com/");
      assert.equal(r.status, status);
      assert.equal(r.error, undefined, `status ${status}`);
      assert.equal(r.errorKind, undefined, `status ${status}`);
      assert.equal(r.loadTimedOut, false, `status ${status}`);
      assert.equal(r.attempts, 1, `status ${status}`);
      assert.deepEqual(r.maintenanceSignals, [], `status ${status}`);
    }
  });

  it("records maintenance markers on a 503 that declares one", async () => {
    const r = await verifyUrl(
      makePage({
        status: 503,
        body: "<html><body>Down for SCHEDULED MAINTENANCE</body></html>",
        headers: { "retry-after": "120" },
      }),
      "https://example.com/"
    );
    assert.deepEqual(r.maintenanceSignals, ["maintenance page content", "Retry-After: 120"]);
  });

  it("matches maintenance markers case-insensitively", async () => {
    for (const marker of ["Scheduled Maintenance", "UNDER MAINTENANCE", "Maintenance Mode"]) {
      const r = await verifyUrl(
        makePage({ status: 503, body: `<p>${marker}</p>` }),
        "https://example.com/"
      );
      assert.deepEqual(r.maintenanceSignals, ["maintenance page content"], marker);
    }
  });

  it("omits Retry-After when no maintenance content corroborates it", async () => {
    // Retry-After alone is not a maintenance signal: servers send it for
    // ordinary overload and for abuse mitigation too.
    const r = await verifyUrl(
      makePage({ status: 503, body: "<p>Service Unavailable</p>", headers: { "retry-after": "30" } }),
      "https://example.com/"
    );
    assert.deepEqual(r.maintenanceSignals, []);
    assert.equal(r.retryAfter, "30", "still reported as a field");
  });

  it("keeps the 503 when page.content() throws", async () => {
    const r = await verifyUrl(
      makePage({ status: 503, contentError: "frame was detached" }),
      "https://example.com/"
    );
    assert.equal(r.status, 503);
    assert.equal(r.errorKind, undefined);
    assert.deepEqual(r.maintenanceSignals, []);
  });

  it("reports NO_RESPONSE when goto returns null", async () => {
    const r = await verifyUrl(makePage({ nullResponse: true }), "https://example.com/");
    assert.equal(r.status, "NO_RESPONSE");
    assert.equal(r.errorKind, undefined);
  });
});

describe("verifyUrl redirect and error reporting", () => {
  it("reports the final URL and sets redirected when it differs", async () => {
    const r = await verifyUrl(
      makePage({ status: 200, finalUrl: "https://example.com/moved" }),
      "https://example.com/"
    );
    assert.equal(r.finalUrl, "https://example.com/moved");
    assert.equal(r.redirected, true);
  });

  it("does not set redirected when the URL is unchanged", async () => {
    const r = await verifyUrl(makePage({ status: 200 }), "https://example.com/");
    assert.equal(r.redirected, false);
  });

  it("names the kind of each thrown error", async () => {
    for (const [message, kind] of [
      ["net::ERR_NAME_NOT_RESOLVED at https://gone.example/", "dns"],
      ["net::ERR_CERT_DATE_INVALID at https://example.com/", "tls"],
      ["net::ERR_CERT_AUTHORITY_INVALID at https://example.com/", "tls"],
      ["net::ERR_SSL_PROTOCOL_ERROR at https://example.com/", "tls"],
      ["net::ERR_INVALID_URL at https://", "invalid-url"],
      ["Protocol error (Page.navigate): Cannot navigate to invalid URL", "invalid-url"],
      ["net::ERR_CONNECTION_REFUSED at https://example.com/", "other"],
      ["net::ERR_CONNECTION_RESET at https://example.com/", "other"],
      ["net::ERR_HTTP2_PROTOCOL_ERROR at https://example.com/", "other"],
      ["something new", "other"],
    ]) {
      const r = await verifyUrl(makePage({ gotoError: message }), "https://example.com/");
      assert.equal(r.errorKind, kind, message);
      assert.equal(r.error, message);
      assert.equal(r.status, undefined, "no status to report");
      assert.equal(Number.isFinite(r.dnsFailedAt), kind === "dns", message);
      assert.equal(r.attempts, 1, message);
    }
  });

  // The issue #412 case: a host that doesn't answer in 30s.
  it("names a navigation timeout and retries it once", async () => {
    for (const message of [
      "page.goto: Timeout 30000ms exceeded.",
      "net::ERR_TIMED_OUT at https://example.com/",
      "net::ERR_CONNECTION_TIMED_OUT at https://example.com/",
    ]) {
      const r = await verifyUrl(makePage({ gotoError: message }), "https://example.com/");
      assert.equal(r.errorKind, "timeout", message);
      assert.equal(r.error, message);
      assert.equal(r.attempts, 2, message);
    }
  });

  it("recognises Playwright's TimeoutError by name", async () => {
    const page = makePage({ status: 200 });
    page.goto = async () => {
      const error = new Error("navigation stalled");
      error.name = "TimeoutError";
      throw error;
    };
    const r = await verifyUrl(page, "https://example.com/");
    assert.equal(r.errorKind, "timeout");
  });

  it("retries a timeout once and uses the second answer", async () => {
    const page = makePage({ gotoError: "page.goto: Timeout 30000ms exceeded.", failTimes: 1, status: 200 });
    const r = await verifyUrl(page, "https://example.com/");
    assert.equal(r.status, 200);
    assert.equal(r.errorKind, undefined);
    assert.equal(r.attempts, 2);
    assert.equal(page.gotoCalls, 2);
  });

  it("does not retry errors other than timeouts", async () => {
    const page = makePage({ gotoError: "net::ERR_NAME_NOT_RESOLVED at https://gone.example/" });
    const r = await verifyUrl(page, "https://gone.example/");
    assert.equal(r.attempts, 1);
    assert.equal(page.gotoCalls, 1);
  });

  it("honours timeoutRetries: 0", async () => {
    const page = makePage({ gotoError: "page.goto: Timeout 30000ms exceeded." });
    const r = await verifyUrl(page, "https://example.com/", { timeoutRetries: 0 });
    assert.equal(r.attempts, 1);
    assert.equal(page.gotoCalls, 1);
  });

  it("falls back to the original URL when goto throws before navigating", async () => {
    // The stub leaves page.url() at about:blank here, so this genuinely
    // exercises verify-url's fallback rather than reading back a URL the stub
    // already navigated to.
    const page = makePage({ gotoError: "boom" });
    assert.equal(page.url(), "about:blank", "precondition: never navigated");
    const r = await verifyUrl(page, "https://example.com/x");
    assert.equal(r.finalUrl, "https://example.com/x");
    assert.equal(r.redirected, false, "about:blank must not count as a redirect");
  });

  it("keeps the redirect destination when goto throws mid-redirect", async () => {
    // Classification of sign-in domains depends on the effective URL, so the
    // last URL navigated to has to survive the throw.
    const page = makePage({ gotoError: "boom", finalUrl: "https://www.linkedin.com/login" });
    const r = await verifyUrl(page, "https://www.linkedin.com/in/someone");
    assert.equal(r.finalUrl, "https://www.linkedin.com/login");
    assert.equal(r.redirected, true);
  });
});

// waitUntil 'load' waits on subresources too, so goto() can time out after the
// server already sent the document. That status must decide the outcome.
describe("verifyUrl when the load event times out after the document arrived", () => {
  const TIMEOUT = "page.goto: Timeout 30000ms exceeded.";

  it("keeps the status of a document that arrived, without retrying", async () => {
    for (const status of [200, 404, 503]) {
      const page = makePage({ gotoError: TIMEOUT, documentResponses: [makeResponse(status)] });
      const r = await verifyUrl(page, "https://example.com/");
      assert.equal(r.status, status);
      assert.equal(r.errorKind, undefined, `status ${status}`);
      assert.equal(r.loadTimedOut, true, `status ${status}`);
      assert.equal(page.gotoCalls, 1, `status ${status}`);
    }
  });

  it("uses the last main-frame response in a redirect chain", async () => {
    const page = makePage({
      gotoError: TIMEOUT,
      documentResponses: [makeResponse(301), makeResponse(404)],
    });
    const r = await verifyUrl(page, "https://example.com/old");
    assert.equal(r.status, 404);
  });

  it("treats a redirect whose target never answered as a timeout", async () => {
    const page = makePage({ gotoError: TIMEOUT, documentResponses: [makeResponse(302)] });
    const r = await verifyUrl(page, "https://example.com/old");
    assert.equal(r.errorKind, "timeout");
  });

  it("ignores navigation responses from child frames", async () => {
    const page = makePage({
      gotoError: TIMEOUT,
      documentResponses: [makeResponse(200, {}, CHILD_FRAME)],
    });
    const r = await verifyUrl(page, "https://example.com/");
    assert.equal(r.errorKind, "timeout");
  });

  it("does not use a document response when the error is not a timeout", async () => {
    const page = makePage({
      gotoError: "net::ERR_CONNECTION_RESET at https://example.com/",
      documentResponses: [makeResponse(200)],
    });
    const r = await verifyUrl(page, "https://example.com/");
    assert.equal(r.status, undefined);
    assert.equal(r.errorKind, "other");
  });

  it("removes its response listener after every attempt", async () => {
    const page = makePage({ gotoError: TIMEOUT });
    await verifyUrl(page, "https://example.com/");
    assert.equal(page.listenerCount, 0);
  });
});

// A resolver hiccup gives a live site the same error as a dead domain, so a DNS
// failure counts only when it happens twice.
describe("confirmDnsFailures", () => {
  const dns = (url, dnsFailedAt = 0) =>
    ({ url, errorKind: "dns", error: "net::ERR_NAME_NOT_RESOLVED", dnsFailedAt, attempts: 1 });
  const ok = url => ({ url, status: 200, attempts: 1 });

  const run = async (results, { answer = dns, remaining = 10, now = 0 } = {}) => {
    const looked = [];
    const sleeps = [];
    let clock = now;
    const retryBudget = {
      remaining,
      record(n) { this.remaining -= n; },
    };
    const checked = await confirmDnsFailures({
      results,
      verify: async url => { looked.push(url); return answer(url); },
      retryBudget,
      now: () => clock,
      sleep: async ms => { sleeps.push(ms); clock += ms; },
    });
    return { checked, looked, sleeps, retryBudget };
  };

  it("confirms a DNS failure that repeats", async () => {
    const { checked, retryBudget } = await run([dns("https://gone.example/")]);
    assert.equal(checked[0].dnsConfirmed, true);
    assert.equal(checked[0].attempts, 2);
    assert.equal(retryBudget.remaining, 9);
  });

  it("uses the second answer when the name resolves", async () => {
    const { checked } = await run([dns("https://a.example/")], { answer: ok });
    assert.equal(checked[0].status, 200);
    assert.equal(checked[0].errorKind, undefined);
    assert.equal(checked[0].dnsConfirmed, undefined);
  });

  it("looks again only at DNS failures, and keeps the order", async () => {
    const results = [ok("https://a.example/"), dns("https://b.example/"), ok("https://c.example/")];
    const { checked, looked } = await run(results);
    assert.deepEqual(looked, ["https://b.example/"]);
    assert.deepEqual(checked.map(r => r.url), results.map(r => r.url));
  });

  it("waits out only what is left of the delay", async () => {
    assert.deepEqual((await run([dns("https://a.example/")])).sleeps, [DNS_RECHECK_DELAY_MS]);
    assert.deepEqual(
      (await run([dns("https://a.example/")], { now: DNS_RECHECK_DELAY_MS - 5 })).sleeps, [5]);
    assert.deepEqual(
      (await run([dns("https://a.example/")], { now: DNS_RECHECK_DELAY_MS + 1 })).sleeps, []);
  });

  it("times each second look from that URL's own failure", async () => {
    const results = [dns("https://a.example/", 0), dns("https://b.example/", 50000)];
    const { sleeps, looked } = await run(results, { now: DNS_RECHECK_DELAY_MS });
    assert.deepEqual(sleeps, [50000]);
    assert.deepEqual(looked, results.map(r => r.url));
  });

  it("throws on a DNS failure with no time, rather than skip the wait", async () => {
    await assert.rejects(run([dns("https://a.example/", null)]), /without a dnsFailedAt/);
  });

  it("does not wait when no DNS failure needs a second look", async () => {
    const { sleeps, looked } = await run([ok("https://a.example/")]);
    assert.deepEqual([sleeps, looked], [[], []]);
  });

  it("leaves a failure unconfirmed once the budget runs out", async () => {
    const results = [dns("https://a.example/"), dns("https://b.example/")];
    const { checked } = await run(results, { remaining: 1 });
    assert.equal(checked[0].dnsConfirmed, true);
    assert.equal(checked[1], results[1]);

    const none = await run(results, { remaining: 0 });
    assert.deepEqual([none.sleeps, none.looked], [[], []]);
    assert.deepEqual(none.checked, results);
  });
});
