import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	GUIDE_PATH,
	LISTS,
	absoluteLink,
	blobBaseFromEnv,
	extractChecklist,
} from '../../scripts/maintenance-checklist.mjs';

const BASE = 'https://github.com/owner/repo/blob/main/';
const guide = readFileSync(new URL(`../../${GUIDE_PATH}`, import.meta.url), 'utf8');
const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/;

describe('the Maintenance Guide', () => {
	for (const heading of Object.values(LISTS)) {
		describe(`## ${heading}`, () => {
			const checklist = extractChecklist(guide, heading, { blobBase: BASE });
			const lines = checklist.split('\n');

			it('holds at least one item', () => {
				assert.ok(lines.some(line => line.startsWith('- [ ] ')));
			});

			it('turns every list item into an unchecked box', () => {
				const listLines = lines.filter(line => LIST_LINE.test(line));
				assert.ok(listLines.length > 0);
				for (const line of listLines) assert.match(line, /^\s*- \[ \] \S/);
			});

			it('leaves no relative link', () => {
				const targets = [...checklist.matchAll(/\]\(([^)\s]+)/g)].map(m => m[1]);
				for (const target of targets) assert.match(target, /^https:\/\//, target);
			});
		});
	}
});

describe('extractChecklist', () => {
	const doc = [
		'# Guide',
		'',
		'## Monthly',
		'',
		'- First [anchor](#procedure)',
		'  - Nested [sibling](./supply-chain.md#pins)',
		'* Star [parent](../link-checking.md)',
		'1. Numbered [web](https://example.com/x) and [mail](mailto:a@example.com)',
		'- [x] Already [root](/README.md) checked',
		'',
		'  A continuation line.',
		'',
		'```bash',
		'- not an item',
		'## Not a heading',
		'```',
		'',
		'## Quarterly',
		'',
		'- Later',
	].join('\n');

	it('returns the section with checkboxes and absolute links', () => {
		const out = extractChecklist(doc, 'Monthly', { blobBase: BASE });
		assert.equal(
			out,
			[
				`- [ ] First [anchor](${BASE}docs/operations/maintenance.md#procedure)`,
				`  - [ ] Nested [sibling](${BASE}docs/operations/supply-chain.md#pins)`,
				`- [ ] Star [parent](${BASE}docs/link-checking.md)`,
				'- [ ] Numbered [web](https://example.com/x) and [mail](mailto:a@example.com)',
				`- [ ] Already [root](${BASE}README.md) checked`,
				'',
				'  A continuation line.',
				'',
				'```bash',
				'- not an item',
				'## Not a heading',
				'```',
			].join('\n')
		);
	});

	it('stops at the next level-two heading', () => {
		assert.equal(extractChecklist(doc, 'Quarterly', { blobBase: BASE }), '- [ ] Later');
	});

	it('accepts CRLF line endings', () => {
		const out = extractChecklist(doc.replace(/\n/g, '\r\n'), 'Quarterly', { blobBase: BASE });
		assert.equal(out, '- [ ] Later');
	});

	it('adds a missing trailing slash to blobBase', () => {
		const out = extractChecklist('## Monthly\n- [a](#b)', 'Monthly', { blobBase: BASE.slice(0, -1) });
		assert.equal(out, `- [ ] [a](${BASE}docs/operations/maintenance.md#b)`);
	});

	it('throws when the heading is missing', () => {
		assert.throws(() => extractChecklist(doc, 'Weekly', { blobBase: BASE }), /"## Weekly" not found/);
	});

	it('ignores a heading inside a fence', () => {
		const fenced = '```\n## Weekly\n- item\n```\n';
		assert.throws(() => extractChecklist(fenced, 'Weekly', { blobBase: BASE }), /not found/);
	});

	it('throws when the heading appears twice', () => {
		const twice = '## Monthly\n- a\n## Monthly\n- b\n';
		assert.throws(() => extractChecklist(twice, 'Monthly', { blobBase: BASE }), /appears 2 times/);
	});

	it('throws when the section holds no list item', () => {
		const empty = '## Monthly\n\nProse only.\n\n## Quarterly\n- a\n';
		assert.throws(() => extractChecklist(empty, 'Monthly', { blobBase: BASE }), /holds no list item/);
	});

	it('throws without blobBase', () => {
		assert.throws(() => extractChecklist(doc, 'Monthly'), /blobBase is required/);
	});
});

describe('absoluteLink', () => {
	it('throws on a link that leaves the repo', () => {
		assert.throws(() => absoluteLink('../../../x.md', BASE), /points outside the repo/);
	});

	it('keeps a protocol-relative link', () => {
		assert.equal(absoluteLink('//example.com/x', BASE), '//example.com/x');
	});
});

describe('blobBaseFromEnv', () => {
	const env = {
		GITHUB_SERVER_URL: 'https://github.com',
		GITHUB_REPOSITORY: 'owner/repo',
		GITHUB_REF_NAME: 'main',
	};

	it('builds the blob URL prefix', () => {
		assert.equal(blobBaseFromEnv(env), BASE);
	});

	it('names each missing variable', () => {
		assert.throws(
			() => blobBaseFromEnv({ ...env, GITHUB_REPOSITORY: '', GITHUB_REF_NAME: undefined }),
			/GITHUB_REPOSITORY, GITHUB_REF_NAME/
		);
	});
});
