#!/usr/bin/env node
/**
 * Prints one of the Maintenance Guide's task lists as a GitHub task list.
 *
 * Usage: node scripts/maintenance-checklist.mjs <monthly|quarterly>
 *
 * The script reads docs/operations/maintenance.md, which it finds from its
 * own folder, so it runs from any working directory. It copies the
 * `## Monthly` or `## Quarterly` section, turns each list item into an
 * unchecked box, and rewrites each relative link into an absolute GitHub
 * link, so the links work in an issue body. It reads GITHUB_SERVER_URL,
 * GITHUB_REPOSITORY, and GITHUB_REF_NAME, which GitHub Actions sets, to build
 * those links.
 *
 * It exits 1 on a usage error, when it can't read the guide, when the heading
 * is missing or repeated, when the section holds no list item, when a link
 * points outside the repo, or when an environment variable is missing.
 *
 * maintenance-reminder.yml runs it to fill the monthly and quarterly
 * reminder issues.
 */

import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { isEntryPoint } from './lib/entry-point.mjs';

export const GUIDE_PATH = 'docs/operations/maintenance.md';
export const LISTS = { monthly: 'Monthly', quarterly: 'Quarterly' };

const FENCE = /^\s*(`{3,}|~{3,})/;
const TOP_HEADING = /^#{1,2}\s/;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
const LINK_TARGET = /\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g;
const HAS_SCHEME = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * Returns each line's fence state: true for a line inside a fenced code
 * block, the fence lines included. An unclosed fence runs to the end.
 */
function fenceMap(lines) {
	const inFence = [];
	let marker = null;
	for (const line of lines) {
		const match = line.match(FENCE);
		if (marker === null) {
			if (match) marker = match[1];
			inFence.push(marker !== null);
		} else {
			inFence.push(true);
			if (match && match[1][0] === marker[0] && match[1].length >= marker.length && line.trim() === match[1]) {
				marker = null;
			}
		}
	}
	return inFence;
}

/**
 * Rewrites one link target for use outside the repo: an anchor points into
 * the guide, a relative path resolves against the guide's folder, and a
 * target with a scheme stays as it is.
 */
export function absoluteLink(target, blobBase) {
	if (HAS_SCHEME.test(target)) return target;
	if (target.startsWith('#')) return `${blobBase}${GUIDE_PATH}${target}`;
	const hashAt = target.indexOf('#');
	const path = hashAt === -1 ? target : target.slice(0, hashAt);
	const anchor = hashAt === -1 ? '' : target.slice(hashAt);
	const joined = path.startsWith('/')
		? posix.normalize(path.slice(1))
		: posix.normalize(posix.join(posix.dirname(GUIDE_PATH), path));
	if (joined === '..' || joined.startsWith('../')) {
		throw new Error(`link "${target}" in ${GUIDE_PATH} points outside the repo`);
	}
	return `${blobBase}${joined}${anchor}`;
}

/**
 * Returns the section under `## <heading>` as a GitHub task list. Each list
 * item becomes `- [ ] ` at its own indentation; other lines pass through.
 * Relative links become absolute links under blobBase.
 */
export function extractChecklist(markdown, heading, { blobBase } = {}) {
	if (!blobBase) throw new Error('blobBase is required');
	const base = blobBase.endsWith('/') ? blobBase : `${blobBase}/`;
	const lines = markdown.split(/\r?\n/);
	const inFence = fenceMap(lines);
	const target = `## ${heading}`;

	const starts = [];
	for (let i = 0; i < lines.length; i++) {
		if (!inFence[i] && lines[i].trim() === target) starts.push(i);
	}
	if (starts.length === 0) throw new Error(`heading "${target}" not found in ${GUIDE_PATH}`);
	if (starts.length > 1) throw new Error(`heading "${target}" appears ${starts.length} times in ${GUIDE_PATH}`);

	let end = lines.length;
	for (let i = starts[0] + 1; i < lines.length; i++) {
		if (!inFence[i] && TOP_HEADING.test(lines[i])) {
			end = i;
			break;
		}
	}

	const out = [];
	let items = 0;
	for (let i = starts[0] + 1; i < end; i++) {
		let line = lines[i];
		if (!inFence[i]) {
			const item = line.match(LIST_ITEM);
			if (item) {
				line = `${item[1]}- [ ] ${item[2]}`;
				items++;
			}
			line = line.replace(LINK_TARGET, (_, href, title) => `](${absoluteLink(href, base)}${title})`);
		}
		out.push(line);
	}
	if (items === 0) throw new Error(`section "${target}" in ${GUIDE_PATH} holds no list item`);

	while (out.length && out[0].trim() === '') out.shift();
	while (out.length && out.at(-1).trim() === '') out.pop();
	return out.join('\n');
}

/** Builds the blob URL prefix from the variables GitHub Actions sets. */
export function blobBaseFromEnv(env = process.env) {
	const missing = ['GITHUB_SERVER_URL', 'GITHUB_REPOSITORY', 'GITHUB_REF_NAME'].filter(name => !env[name]?.trim());
	if (missing.length) throw new Error(`missing environment variable: ${missing.join(', ')}`);
	return `${env.GITHUB_SERVER_URL.trim()}/${env.GITHUB_REPOSITORY.trim()}/blob/${env.GITHUB_REF_NAME.trim()}/`;
}

function main(argv) {
	const [list, ...extra] = argv;
	if (!Object.hasOwn(LISTS, list ?? '') || extra.length) {
		throw new Error('usage: node scripts/maintenance-checklist.mjs <monthly|quarterly>');
	}
	const blobBase = blobBaseFromEnv();
	const markdown = readFileSync(new URL(`../${GUIDE_PATH}`, import.meta.url), 'utf8');
	process.stdout.write(`${extractChecklist(markdown, LISTS[list], { blobBase })}\n`);
}

if (isEntryPoint(import.meta.url)) {
	try {
		main(process.argv.slice(2));
	} catch (err) {
		console.error(`maintenance-checklist: ${err.message}`);
		process.exit(1);
	}
}
