import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  findTickedUrls,
  renderHistory,
  selectNights,
  validateNight,
} from "../../scripts/link-history.mjs";

const TODAY = "2027-04-01";
const URL_A = "https://a.example/x";

const link = (url = URL_A, reason = "the browser got a 403", pages = ["/posts/x/"]) =>
  ({ url, outcome: "unknown", reason, pages });

const dateBefore = days =>
  new Date(Date.parse(TODAY) - days * 86400000).toISOString().slice(0, 10);

const night = (daysAgo, links = [link()], time = "06:30:00") => {
  const date = dateBefore(daysAgo);
  return { date, checkedAt: `${date}T${time}.000Z`, links };
};

/** Seven nights, newest first; linksFor(i) gives night i's links. */
const week = (linksFor = () => [link()]) =>
  Array.from({ length: 7 }, (_, i) => night(i, linksFor(i)));

const render = (nights, previousBodies = []) =>
  renderHistory({ nights, previousBodies, today: TODAY });

describe("renderHistory", () => {
  it("lists a link that failed on all seven nights", () => {
    assert.match(
      render(week()),
      /^- \[ \] <https:\/\/a\.example\/x> on `\/posts\/x\/` — the browser got a 403$/m
    );
  });

  it("drops a link with one good load inside the week", () => {
    assert.equal(
      render(week(i => (i === 3 ? [] : [link()]))),
      "No link failed on all of the last 7 nights."
    );
  });

  it("counts a link that alternates between dead and couldn't tell", () => {
    const text = render(week(i => [{ ...link(), outcome: i % 2 ? "dead" : "unknown" }]));
    assert.match(text, /a\.example/);
  });

  it("ignores a good load from before the last seven saved nights", () => {
    assert.match(render([...week(), night(8, [])]), /a\.example/);
  });

  it("gives the most frequent reason, and the newest on a tie", () => {
    const reasons = r => week(i => [link(URL_A, r[i])]);
    assert.match(render(reasons(["b", "a", "a", "a", "a", "b", "b"])), / — a$/m);
    assert.match(render(reasons(["b", "a", "a", "a", "b", "b", "c"])), / — b$/m);
  });

  it("counts the other pages", () => {
    const pages = n => render(week(() => [link(URL_A, "r", ["/", "/b/", "/c/"].slice(0, n))]));
    assert.match(pages(1), /on `\/` — r/);
    assert.match(pages(2), /on `\/` and 1 more page — r/);
    assert.match(pages(3), /on `\/` and 2 more pages — r/);
    assert.match(pages(0), /x> — r/);
  });

  it("puts GitHub URLs in code format, so GitHub posts no cross-reference", () => {
    const text = render(week(() => [
      link("https://github.com/a/b/issues/1"),
      link("https://gist.github.com/a"),
      link("https://notgithub.com/"),
    ]));
    assert.match(text, /- \[ \] `https:\/\/github\.com\/a\/b\/issues\/1`/);
    assert.match(text, /- \[ \] `https:\/\/gist\.github\.com\/a`/);
    assert.match(text, /- \[ \] <https:\/\/notgithub\.com\/>/);
  });

  it("says the history is too short below seven nights", () => {
    const text = render(week().slice(0, 6));
    assert.match(text, /too short.*saved 6 of the 7 nights/);
    assert.doesNotMatch(text, /a\.example/);
  });
});

describe("selectNights", () => {
  it("keeps the newest run of a date", () => {
    const early = night(0, [], "01:00:00");
    const late = night(0, [link()], "09:00:00");
    for (const order of [[early, late], [late, early]]) {
      assert.deepEqual(selectNights(order, TODAY), [late]);
    }
  });

  it("does not count two runs of one date as two nights", () => {
    assert.match(render([...week().slice(0, 6), night(0, [link()], "20:00:00")]), /saved 6/);
  });

  it("leaves out nights older than 14 days, and spans a gap inside them", () => {
    assert.equal(selectNights([night(14), night(15)], TODAY).length, 1);
    const gappy = [0, 1, 2, 5, 9, 12, 14].map(d => night(d));
    assert.match(render(gappy), /a\.example/);
  });
});

describe("ticked links", () => {
  const listed = render(week());
  const ticked = listed.replace("- [ ]", "- [x]");

  it("leaves out a link the previous issue ticked, and says how many", () => {
    const text = render(week(), [ticked]);
    assert.doesNotMatch(text, /a\.example/);
    assert.match(text, /No link needs a look this quarter\./);
    assert.match(text, /leaves out 1 link that/);
  });

  it("lists the link again in the issue after that", () => {
    // That issue reads only the one before it, which no longer lists the link.
    const nextQuarter = render(week(), [ticked]);
    assert.match(render(week(), [nextQuarter]), /a\.example/);
  });

  it("keeps a link whose box stayed empty", () => {
    assert.match(render(week(), [listed]), /a\.example/);
  });

  it("reads both formats, a capital X, and CRLF", () => {
    const body = "- [X] <https://a.example/> on `/`\r\n- [x] `https://github.com/a` — r\r\n- [ ] <https://b.example/>\r\n- [x] Rotate a token\r\n";
    assert.deepEqual([...findTickedUrls([body])], ["https://a.example/", "https://github.com/a"]);
  });

  it("matches a URL that needed encoding", () => {
    const nights = week(() => [link("https://a.example/<b>`c`")]);
    const first = render(nights);
    assert.match(first, /<https:\/\/a\.example\/%3Cb%3E%60c%60>/);
    assert.match(render(nights, [first.replace("- [ ]", "- [x]")]), /leaves out 1 link/);
  });
});

describe("validateNight", () => {
  it("throws on a malformed file, and names it", () => {
    const good = night(0);
    assert.equal(validateNight(good, "f.json"), good);
    for (const bad of [
      null,
      {},
      { ...good, date: "yesterday" },
      { ...good, checkedAt: undefined },
      { ...good, links: {} },
      { ...good, links: [{ url: "nope", reason: "r", pages: [] }] },
      { ...good, links: [{ url: URL_A, pages: [] }] },
      { ...good, links: [{ url: URL_A, reason: "r" }] },
    ]) {
      assert.throws(() => validateNight(bad, "f.json"), /^Error: f\.json: /);
    }
  });
});

describe("command line", () => {
  const SCRIPT = "scripts/link-history.mjs";
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });

  it("reads nested files, and fails on bad input", t => {
    const dir = mkdtempSync(join(tmpdir(), "link-history-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const results = join(dir, "results");
    const now = Date.now();
    for (let i = 0; i < 7; i++) {
      const checkedAt = new Date(now - i * 86400000).toISOString();
      mkdirSync(join(results, String(i)), { recursive: true });
      writeFileSync(
        join(results, String(i), "link-results.json"),
        JSON.stringify({ date: checkedAt.slice(0, 10), checkedAt, links: [link()] })
      );
    }
    const issues = join(dir, "issues.json");
    writeFileSync(issues, "[]");

    const ok = run("--results", results, "--previous-issues", issues);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /a\.example/);

    writeFileSync(issues, '{"message": "Not Found"}');
    assert.equal(run("--results", results, "--previous-issues", issues).status, 1);

    writeFileSync(join(results, "broken.json"), "{");
    const broken = run("--results", results);
    assert.equal(broken.status, 1);
    assert.match(broken.stderr, /broken\.json: not valid JSON/);

    assert.equal(run().status, 1);
    assert.equal(run("--results", join(dir, "missing")).status, 1);
  });
});
