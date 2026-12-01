import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntryPoint } from '../../scripts/lib/entry-point.mjs';

const HELPER_URL = new URL('../../scripts/lib/entry-point.mjs', import.meta.url).href;
const HELPER_PATH = fileURLToPath(HELPER_URL);
const CHECKLIST = fileURLToPath(new URL('../../scripts/maintenance-checklist.mjs', import.meta.url));

describe('isEntryPoint', () => {
	let dir;
	before(() => {
		dir = mkdtempSync(join(tmpdir(), 'entry-point-'));
	});
	after(() => rmSync(dir, { recursive: true, force: true }));

	it('matches the path Node started', () => {
		assert.equal(isEntryPoint(HELPER_URL, HELPER_PATH), true);
	});

	it('matches a symlink to the module', () => {
		const link = join(dir, 'helper-link.mjs');
		symlinkSync(HELPER_PATH, link);
		assert.equal(isEntryPoint(HELPER_URL, link), true);
	});

	it('rejects another file', () => {
		assert.equal(isEntryPoint(HELPER_URL, CHECKLIST), false);
	});

	it('rejects a missing argv[1]', () => {
		assert.equal(isEntryPoint(HELPER_URL, undefined), false);
	});

	it('rejects a path that does not exist', () => {
		assert.equal(isEntryPoint(HELPER_URL, join(dir, 'missing.mjs')), false);
	});

	it('lets a script run through a symlinked path', () => {
		const link = join(dir, 'checklist-link.mjs');
		symlinkSync(CHECKLIST, link);
		const out = execFileSync(process.execPath, [link, 'monthly'], {
			encoding: 'utf8',
			env: {
				...process.env,
				GITHUB_SERVER_URL: 'https://github.com',
				GITHUB_REPOSITORY: 'owner/repo',
				GITHUB_REF_NAME: 'main',
			},
		});
		assert.match(out, /^- \[ \] \S/m);
	});
});
