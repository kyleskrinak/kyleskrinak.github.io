#!/usr/bin/env node
/**
 * Prints the links that failed on every one of the last seven nights that
 * linkwatch saved, as a GitHub task list.
 *
 * Usage: node scripts/link-history.mjs --results <dir> [--previous-issues <file>]
 *
 *   --results          a folder that holds the files check-links.js writes when
 *                      LINK_RESULTS_FILE is set; the script reads every .json
 *                      file in it, at any depth
 *   --previous-issues  a JSON array of the previous quarter's issues, each with
 *                      a `body`; the list leaves out each link those issues
 *                      show with a ticked box
 *
 * A link qualifies only when it failed, dead or "couldn't tell", on all seven
 * nights. One good load in that week proves the link is alive. With fewer than
 * seven nights saved in the last 14 days, the script says so and lists nothing.
 *
 * It exits 1 on a usage error, or when it can't read or understand a file.
 *
 * maintenance-reminder.yml runs it to fill the quarterly reminder issue.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isEntryPoint } from './lib/entry-point.mjs';

export const NIGHTS_REQUIRED = 7;
export const WINDOW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TICKED_LINK = /^\s*[-*+]\s+\[[xX]\]\s+(?:<(https?:\/\/[^>\s]+)>|`(https?:\/\/[^`\s]+)`)/;

/** Encodes the characters that would end an autolink or a code span early. */
const normalizeUrl = url =>
  url.replace(/[<>`]/g, char => encodeURIComponent(char));

const isGitHubUrl = url => {
  const { hostname } = new URL(url);
  return hostname === 'github.com' || hostname.endsWith('.github.com');
};

/** Throws unless the data has the shape check-links.js writes. */
export function validateNight(data, source) {
  const fail = what => { throw new Error(`${source}: ${what}`); };
  if (data === null || typeof data !== 'object') fail('not a results object');
  if (!DATE.test(data.date) || Number.isNaN(Date.parse(data.date))) fail('missing or malformed "date"');
  if (typeof data.checkedAt !== 'string' || Number.isNaN(Date.parse(data.checkedAt))) {
    fail('missing or malformed "checkedAt"');
  }
  if (!Array.isArray(data.links)) fail('"links" is not an array');
  for (const link of data.links) {
    if (!URL.canParse(link?.url)) fail(`link with a bad "url": ${JSON.stringify(link)}`);
    if (typeof link.reason !== 'string') fail(`no "reason" for ${link.url}`);
    if (!Array.isArray(link.pages) || !link.pages.every(p => typeof p === 'string')) {
      fail(`bad "pages" for ${link.url}`);
    }
  }
  return data;
}

function readJson(file) {
  const text = readFileSync(file, 'utf8');
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${file}: not valid JSON (${err.message})`, { cause: err });
  }
}

export function readNights(dir) {
  return readdirSync(dir, { recursive: true })
    .filter(name => name.endsWith('.json'))
    .map(name => join(dir, name))
    .map(file => validateNight(readJson(file), file));
}

/**
 * The newest seven nights from the last 14 days, newest first. A date with
 * more than one run counts once, by its newest run.
 */
export function selectNights(nights, today) {
  const cutoff = new Date(Date.parse(today) - WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const byDate = new Map();
  for (const night of nights) {
    if (night.date < cutoff || night.date > today) continue;
    const kept = byDate.get(night.date);
    if (!kept || Date.parse(night.checkedAt) > Date.parse(kept.checkedAt)) {
      byDate.set(night.date, night);
    }
  }
  return [...byDate.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, NIGHTS_REQUIRED);
}

/** The most frequent reason. On a tie, the newest night's reason wins. */
function usualReason(reasons) {
  const counts = new Map();
  for (const reason of reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

/**
 * Links present on every given night, with the newest night's pages.
 * @param {Object[]} nights - from selectNights, newest first
 */
export function findStuckLinks(nights) {
  if (nights.length < NIGHTS_REQUIRED) return [];
  const lookups = nights.map(night =>
    new Map(night.links.map(link => [normalizeUrl(link.url), link])));
  const [newest] = lookups;
  return [...newest]
    .filter(([url]) => lookups.every(lookup => lookup.has(url)))
    .map(([url, link]) => ({
      url,
      pages: link.pages,
      reason: usualReason(lookups.map(lookup => lookup.get(url).reason))
    }));
}

/** The links with a ticked box in the given issue bodies. */
export function findTickedUrls(bodies) {
  const ticked = new Set();
  for (const body of bodies) {
    for (const line of body.split(/\r?\n/)) {
      const match = line.match(TICKED_LINK);
      if (match) ticked.add(match[1] ?? match[2]);
    }
  }
  return ticked;
}

function formatLink({ url, pages, reason }) {
  // GitHub posts a cross-reference on an issue or pull request that another
  // issue links to. Code format prevents that.
  const target = isGitHubUrl(url) ? `\`${url}\`` : `<${url}>`;
  const more = pages.length - 1;
  const where = pages.length === 0
    ? ''
    : ` on \`${pages[0]}\`${more > 0 ? ` and ${more} more page${more === 1 ? '' : 's'}` : ''}`;
  return `- [ ] ${target}${where} — ${reason}`;
}

/** Builds the Markdown that goes under the workflow's heading. */
export function renderHistory({ nights, previousBodies = [], today }) {
  const selected = selectNights(nights, today);
  if (selected.length < NIGHTS_REQUIRED) {
    return `The history is too short to list anything: linkwatch saved ${selected.length} of the ${NIGHTS_REQUIRED} nights this list needs in the last ${WINDOW_DAYS} days.`;
  }

  const stuck = findStuckLinks(selected);
  const ticked = findTickedUrls(previousBodies);
  const listed = stuck.filter(link => !ticked.has(link.url));
  const cleared = stuck.length - listed.length;

  const lines = [];
  if (listed.length === 0) {
    lines.push(cleared === 0
      ? `No link failed on all of the last ${NIGHTS_REQUIRED} nights.`
      : 'No link needs a look this quarter.');
  } else {
    lines.push(
      `Each link below failed on all of the last ${NIGHTS_REQUIRED} nights that linkwatch saved. Open each one. Tick it if it works, or fix it if it doesn't. The next quarterly issue leaves out each link you tick, and the one after that lists the link again if it still fails.`,
      '',
      ...listed.map(formatLink)
    );
  }
  if (cleared > 0) {
    lines.push('', `This list leaves out ${cleared} link${cleared === 1 ? '' : 's'} that last quarter's issue shows with a ticked box.`);
  }
  return lines.join('\n');
}

function readPreviousBodies(file) {
  const issues = readJson(file);
  if (!Array.isArray(issues) || !issues.every(issue => typeof issue?.body === 'string')) {
    throw new Error(`${file}: expected a JSON array of issues, each with a "body"`);
  }
  return issues.map(issue => issue.body);
}

function main() {
  const { values } = parseArgs({
    options: {
      results: { type: 'string' },
      'previous-issues': { type: 'string' }
    }
  });
  if (!values.results) {
    throw new Error('Usage: node scripts/link-history.mjs --results <dir> [--previous-issues <file>]');
  }
  console.log(renderHistory({
    nights: readNights(values.results),
    previousBodies: values['previous-issues'] ? readPreviousBodies(values['previous-issues']) : [],
    today: new Date().toISOString().slice(0, 10)
  }));
}

if (isEntryPoint(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exitCode = 1;
  }
}
