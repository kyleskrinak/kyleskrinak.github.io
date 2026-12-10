import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * The `overrides` block in package.json is a security control surface, not a
 * convenience: every entry pins an advisory-affected transitive dependency to the
 * oldest version that resolves its advisory. Renovate edits that block unattended,
 * and nothing else in CI validates it -- package-lock.json is lockfileVersion 3,
 * whose root `packages[""]` entry records no `overrides` key at all, so no tooling
 * compares the declared overrides against the resolved tree.
 *
 * Two real regressions motivate the assertions below:
 *
 *   - 7568222 pinned js-yaml to 4.3.1 for GHSA-5p4m-2wfm-xmqj (quadratic `!!omap`
 *     CPU blowup, affected range >=4.0.0 <4.3.1). A bare tree-wide entry also
 *     dragged markdownlint-cli2 from js-yaml 5.2.2 down to 4.3.1 -- a major
 *     downgrade of a package the advisory never covered -- and `npm ls` reported
 *     ELSPROBLEMS. The nested markdownlint-cli2 exception exists solely to undo
 *     that. Renovate PR #372 later rewrote the exception back to the top-level
 *     value, recreating the exact breakage the carve-out existed to prevent.
 *
 *   - a5e5a21 walked the fast-uri pin across a major boundary with no human review.
 *     PR #425 moved it back to 3.x, inside ajv's ^3.0.1.
 *
 *   - Astro 7.4 moved to devalue ^6.0.2 while the tree-wide pin held 5.9.4. npm
 *     reports a forced copy as "overridden", never "invalid", so the build stayed
 *     green while Astro's `uneval` replacers -- which Astro wrote for v6's `js` tag -- received
 *     v5's nested `uneval` and serialized a `URL` as `["new URL(",")"]`.
 *
 * package.json cannot carry comments, which is what made the carve-out easy to
 * clobber by accident. This file is where that rationale lives.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const readJson = (name) => JSON.parse(readFileSync(join(repoRoot, name), 'utf8'));

const pkg = readJson('package.json');
const lock = readJson('package-lock.json');

/**
 * Oldest version that resolves each advisory, from the commit that introduced the
 * pin. Renovate or a person may bump an override upward freely; a pin below its
 * floor silently reopens the advisory, and this suite must fail it.
 *
 * c1adf43 -- "pin advisory-affected transitive deps via overrides":
 *   devalue (DoS), fast-uri (path traversal / host confusion),
 *   fast-xml-builder (XML injection), fast-xml-parser, flatted,
 *   brace-expansion, and postcss (XSS).
 * 7568222 -- js-yaml, GHSA-5p4m-2wfm-xmqj.
 *
 * PR #425 dropped devalue's floor (5.8.1) along with its pin: Astro 7.4, its only
 * dependent, declares ^6.0.2, which excludes the advisory's range on its own.
 * PR #425 also raised fast-uri's floor to 3.1.9 (GHSA-w74x-v6f9-j3xg,
 * GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp) and added
 * markdown-it's, which only the nested markdownlint-cli2 override carries
 * (GHSA-gfr2-rv44-r23c, GHSA-vfgh-jcmw-g37q). markdownlint-cli2 0.24.1 pins
 * markdown-it 15.0.3 itself, so that floor went with its override; the top-level
 * markdown-it 14.x copy carries its own fixes and never had a pin.
 * fflate (GHSA-px8p-9vwx-vf98) and postcss-selector-parser (GHSA-rj75-hqrm-r3gf)
 * have nested overrides only: satori and @tailwindcss/typography each pin a
 * vulnerable copy exactly, and every other dependent already resolves a patched one.
 * 4d90918 moved the fast-xml-parser pin to 5.12.0 and left its floor at 5.7.0, which
 * admitted three later advisories. Its floor now sits at 5.12.1, the oldest release
 * that fixes GHSA-8r6m-32jq-jx6q, GHSA-474x-hrwr-fgx4, and GHSA-7cfw-w2rf-f3jc.
 */
const ADVISORY_FLOORS = {
	'fast-uri': '3.1.9',
	'fast-xml-builder': '1.1.7',
	'fast-xml-parser': '5.12.1',
	fflate: '0.7.5',
	flatted: '3.4.2',
	'brace-expansion': '5.0.6',
	'js-yaml': '4.3.1',
	postcss: '8.5.10',
	'postcss-selector-parser': '6.1.5',
};

/**
 * package.json writes each override as an exact pin, so an exact-version comparison
 * is enough. This throws on anything else instead of coercing it -- a pin this
 * cannot parse is a pin this cannot vouch for.
 */
const parseExact = (version, label) => {
	const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
	assert.ok(
		match,
		`${label} must be an exact x.y.z pin so its advisory floor can be checked, got "${version}"`,
	);
	return match.slice(1, 4).map(Number);
};

const isAtLeast = (version, floor, label) => {
	const a = parseExact(version, label);
	const b = parseExact(floor, `floor for ${label}`);
	for (let i = 0; i < 3; i += 1) {
		if (a[i] !== b[i]) return a[i] > b[i];
	}
	return true;
};

/**
 * Whether `version` satisfies `range`, for the range forms dependents of the pinned
 * packages actually declare: exact, caret, tilde, `*`, and `||` unions of those.
 * Anything else throws, for the same reason `parseExact` does.
 */
const satisfies = (version, range, label) =>
	range.split('||').some((alternative) => {
		const spec = alternative.trim();
		if (spec === '*' || spec === '') return true;
		const match = /^([\^~]?)(\d+\.\d+\.\d+)$/.exec(spec);
		assert.ok(
			match,
			`${label} declares range "${range}", which this check cannot evaluate. Extend satisfies().`,
		);
		const [, op, base] = match;
		if (!isAtLeast(version, base, label)) return false;
		if (op === '') return version === base;
		const [major, minor, patch] = parseExact(version, label);
		const [baseMajor, baseMinor, basePatch] = parseExact(base, label);
		if (op === '~') return major === baseMajor && minor === baseMinor;
		// Caret: the leftmost non-zero component must not change.
		if (baseMajor > 0) return major === baseMajor;
		if (baseMinor > 0) return major === 0 && minor === baseMinor;
		return major === 0 && minor === 0 && patch === basePatch;
	});

/**
 * Overrides that deliberately force a version outside a dependent's declared range,
 * each under the key `"<dependent> > <dependency>"`. Each entry records the `range`
 * the dependent declares and the `version` the override forces, as its reason
 * reviewed them; a different range or version under the same key fails until
 * someone reviews that mismatch. An out-of-range override that this object lacks fails.
 */
const OUT_OF_RANGE_EXCEPTIONS = {
	'satori > fflate': {
		range: '0.7.3',
		version: '0.7.5',
		reason:
			'satori 0.63.2 pins 0.7.3 exactly; 0.7.5 is the patch release that fixes GHSA-px8p-9vwx-vf98 ' +
			"(unzipSync infinite loop on malformed ZIP64). satori's own @shuding/opentype.js already " +
			'declares ^0.7.3 and resolves 0.7.5. Drop this when satori unpins.',
	},
	'@tailwindcss/typography > postcss-selector-parser': {
		range: '6.0.10',
		version: '6.1.5',
		reason:
			'@tailwindcss/typography 0.5.20 pins 6.0.10 exactly; 6.1.5 is the oldest release that fixes ' +
			'GHSA-rj75-hqrm-r3gf (quadratic flat-selector parsing). It stays on the 6.x line the plugin ' +
			'targets. Drop this when @tailwindcss/typography unpins.',
	},
};

/**
 * These run at module load, so they must not throw on malformed input: a bare
 * `Object.entries(undefined)` here would crash the file before any test ran,
 * replacing the deliberate assertion below with an opaque loader error. The raw
 * values stay available so the first test can still report what was actually wrong.
 */
const rawOverrides = pkg.overrides;
const overrides = rawOverrides && typeof rawOverrides === 'object' ? rawOverrides : {};

const rawLockPackages = lock.packages;
const lockPackages = rawLockPackages && typeof rawLockPackages === 'object' ? rawLockPackages : {};

/** Entries whose value is a string: a tree-wide pin for that package. */
const topLevel = Object.entries(overrides).filter(([, value]) => typeof value === 'string');

/** Entries whose value is an object: per-parent exceptions to a tree-wide pin. */
const nested = Object.entries(overrides).filter(
	([, value]) => value && typeof value === 'object' && !Array.isArray(value),
);

/**
 * The lockfile path that `name` resolves to from the package at `fromPath`, walking
 * up through enclosing `node_modules` the way Node does, or null if none resolves.
 */
const resolveFrom = (fromPath, name) => {
	let base = fromPath;
	for (;;) {
		const candidate = base ? `${base}/node_modules/${name}` : `node_modules/${name}`;
		if (lockPackages[candidate]?.version) return candidate;
		if (!base) return null;
		const cut = base.lastIndexOf('/node_modules/');
		base = cut === -1 ? '' : base.slice(0, cut);
	}
};

/**
 * Every place a package declares a range for an overridden dependency that the
 * resolved copy does not satisfy, as `{ key, path, range, resolvedPath, version }`.
 * npm installs only the root project's devDependencies, so this checks only the root's.
 */
const findOutOfRange = () => {
	const pinnedNames = new Set([
		...topLevel.map(([name]) => name),
		...nested.flatMap(([, block]) => Object.keys(block)),
	]);
	const found = [];
	for (const [path, entry] of Object.entries(lockPackages)) {
		const fields = ['dependencies', 'optionalDependencies', 'peerDependencies'];
		if (!path) fields.push('devDependencies');
		const dependent = path ? `/${path}`.split('/node_modules/').at(-1) : '(root)';
		for (const field of fields) {
			for (const [name, range] of Object.entries(entry?.[field] ?? {})) {
				if (!pinnedNames.has(name)) continue;
				const resolvedPath = resolveFrom(path, name);
				if (!resolvedPath) continue; // npm skipped this optional or peer dependency
				const { version } = lockPackages[resolvedPath];
				if (satisfies(version, range, `${path || '(root)'} > ${name}`)) continue;
				found.push({
					key: `${dependent} > ${name}`,
					path: path || '(root)',
					range,
					resolvedPath,
					version,
				});
			}
		}
	}
	return found;
};

/**
 * Every dependency on an overridden package, at any depth, as
 * `{ from, name, resolvedPath, version, carveOut }`: the package that declares it,
 * the copy Node loads for it, that copy's version, and the nested carve-out that
 * governs it (null when the tree-wide pin does).
 *
 * Where npm puts a copy on disk says nothing about which override governs it: a
 * from-scratch resolve hoists whichever copy npm meets first, and PR #457's lockfile
 * put markdownlint-cli2's js-yaml 5.x at the root `node_modules/js-yaml` and the
 * tree-wide 4.3.2 under `@astrojs/mdx`. So this walks the logical tree down from the
 * root instead. npm applies a nested override to its parent's whole subtree ("a
 * child (or grandchild, or great grandchild, etc)", per the npm docs), so a
 * dependency's governing override is the innermost carve-out parent on the walk that
 * names it.
 */
const findPinnedDependencies = () => {
	const pinnedNames = new Set([
		...topLevel.map(([name]) => name),
		...nested.flatMap(([, block]) => Object.keys(block)),
	]);
	const carveOutParents = new Set(nested.map(([parent]) => parent));
	const found = [];
	const visited = new Set();
	// `carveOuts` lists the carve-out parents on the walk to `path`, outermost first.
	const pending = [{ path: '', carveOuts: [] }];
	while (pending.length > 0) {
		const { path, carveOuts } = pending.pop();
		const key = `${path}\n${carveOuts.join('\n')}`;
		if (visited.has(key)) continue;
		visited.add(key);

		const fields = ['dependencies', 'optionalDependencies', 'peerDependencies'];
		if (!path) fields.push('devDependencies');
		for (const field of fields) {
			for (const name of Object.keys(lockPackages[path]?.[field] ?? {})) {
				const resolvedPath = resolveFrom(path, name);
				if (!resolvedPath) continue; // npm skipped this optional or peer dependency
				if (pinnedNames.has(name)) {
					found.push({
						from: path || '(root)',
						name,
						resolvedPath,
						version: lockPackages[resolvedPath].version,
						carveOut: carveOuts.findLast((parent) => name in overrides[parent]) ?? null,
					});
				}
				const entersCarveOut = carveOutParents.has(name) && !carveOuts.includes(name);
				pending.push({
					path: resolvedPath,
					carveOuts: entersCarveOut ? [...carveOuts, name] : carveOuts,
				});
			}
		}
	}
	return found;
};

test('overrides block is present and non-empty', () => {
	assert.ok(
		rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides),
		'package.json must declare an overrides block -- every entry is an advisory pin',
	);
	assert.ok(topLevel.length > 0, 'expected at least one tree-wide override pin');
});

test('lockfile exposes a package map to check against', () => {
	assert.ok(
		rawLockPackages && typeof rawLockPackages === 'object',
		'package-lock.json has no `packages` map, so no override can be verified against the ' +
			'resolved tree. Expected lockfileVersion 2 or 3.',
	);
});

test('every override sits at or above its advisory floor', () => {
	const checked = [];

	for (const [name, version] of topLevel) {
		const floor = ADVISORY_FLOORS[name];
		if (!floor) continue;
		assert.ok(
			isAtLeast(version, floor, `override "${name}"`),
			`override "${name}" is pinned to ${version}, below its advisory floor ${floor}. ` +
				'Bumping upward is fine; dropping below the floor reopens the advisory.',
		);
		checked.push(name);
	}

	// Nested exceptions must clear the same floor -- a carve-out is an exemption
	// from the tree-wide *version*, never from the advisory itself.
	for (const [parent, block] of nested) {
		for (const [name, version] of Object.entries(block)) {
			const floor = ADVISORY_FLOORS[name];
			if (!floor) continue;
			assert.ok(
				isAtLeast(version, floor, `override "${parent}" > "${name}"`),
				`nested override "${parent}" > "${name}" is pinned to ${version}, ` +
					`below its advisory floor ${floor}.`,
			);
		}
	}

	assert.ok(
		checked.length > 0,
		'no override matched a known advisory floor -- ADVISORY_FLOORS has drifted from package.json',
	);
});

test('every known advisory floor still has a matching override', () => {
	// Guards the other direction: a pin that someone deletes silently would otherwise
	// leave this suite green while the advisory went unpinned.
	const pinned = new Set([
		...topLevel.map(([name]) => name),
		...nested.flatMap(([, block]) => Object.keys(block)),
	]);
	for (const name of Object.keys(ADVISORY_FLOORS)) {
		assert.ok(
			pinned.has(name),
			`"${name}" has a recorded advisory floor but no override pin. ` +
				'If you dropped the pin on purpose, remove it from ADVISORY_FLOORS with a note.',
		);
	}
});

test('no nested carve-out has collapsed into its tree-wide pin', () => {
	for (const [parent, block] of nested) {
		for (const [name, version] of Object.entries(block)) {
			const treeWide = overrides[name];
			if (typeof treeWide !== 'string') continue;
			assert.notEqual(
				version,
				treeWide,
				`nested override "${parent}" > "${name}" (${version}) equals the tree-wide ` +
					`pin for "${name}". A carve-out that matches the value it exempts from is ` +
					'the collapse signature PR #372 showed -- either someone rewrote it by ' +
					'mistake, or it is now redundant and someone should delete it deliberately.',
			);
		}
	}
});

test('markdownlint-cli2 keeps its js-yaml 5.x carve-out', () => {
	const carveOut = overrides['markdownlint-cli2']?.['js-yaml'];
	assert.ok(
		carveOut,
		'the markdownlint-cli2 > js-yaml carve-out is missing. Without it the tree-wide ' +
			'js-yaml pin downgrades markdownlint-cli2 across a major boundary (7568222: npm ls ELSPROBLEMS).',
	);
	assert.equal(
		parseExact(carveOut, 'markdownlint-cli2 > js-yaml')[0],
		5,
		`markdownlint-cli2 must stay on js-yaml 5.x, got ${carveOut}`,
	);
});

test('lockfile resolves each nested carve-out to its declared version', () => {
	// The half that let #372 through CI: that PR's package.json and lockfile
	// disagreed, and nothing compared them.
	const dependencies = findPinnedDependencies();
	for (const [parent, block] of nested) {
		for (const [name, version] of Object.entries(block)) {
			const governed = dependencies.filter((dep) => dep.carveOut === parent && dep.name === name);
			assert.ok(
				governed.length > 0,
				`nothing under "${parent}" in the lockfile depends on "${name}", so the ` +
					`"${parent}" > "${name}" carve-out governs nothing. Run \`npm install\` and commit ` +
					`the lockfile, or drop the carve-out deliberately if ${parent} no longer needs it.`,
			);
			for (const { from, resolvedPath, version: resolved } of governed) {
				assert.equal(
					resolved,
					version,
					`${from} loads ${resolvedPath} at ${resolved}, but package.json's "${parent}" > ` +
						`"${name}" carve-out pins it to ${version}. package.json and package-lock.json ` +
						'disagree -- run `npm install`.',
				);
			}
		}
	}
});

test('lockfile resolves each tree-wide pin everywhere it is not carved out', () => {
	// A tree-wide override applies at every depth, and the root `node_modules/<name>`
	// copy may belong to a carve-out (see findPinnedDependencies), so this checks the
	// copy each dependent actually loads rather than any one path.
	const dependencies = findPinnedDependencies();
	for (const [name, version] of topLevel) {
		const governed = dependencies.filter((dep) => dep.name === name && dep.carveOut === null);
		assert.ok(
			governed.length > 0,
			`package.json pins "${name}" to ${version} but nothing in the lockfile depends on it ` +
				'outside a carve-out. The pin is vestigial -- drop it, and its ADVISORY_FLOORS ' +
				'entry, once the dependency is genuinely gone.',
		);
		for (const { from, resolvedPath, version: resolved } of governed) {
			assert.equal(
				resolved,
				version,
				`${from} loads ${resolvedPath} at ${resolved}, but package.json pins "${name}" to ` +
					`${version}. Either package.json and package-lock.json disagree -- run ` +
					'`npm install` -- or this dependent needs a deliberate nested carve-out.',
			);
		}
	}
});

test('no override forces a version outside a range its dependent declares', () => {
	for (const { key, path, range, resolvedPath, version } of findOutOfRange()) {
		const exception = OUT_OF_RANGE_EXCEPTIONS[key];
		assert.ok(
			exception,
			`${path} declares "${range}", but the overrides force ${resolvedPath} to ${version}. ` +
				'npm applies an override silently, so nothing else catches this. Move the pin into the ' +
				"dependent's range, drop it if the range already excludes the advisory, or record a " +
				`reviewed reason under OUT_OF_RANGE_EXCEPTIONS["${key}"].`,
		);
		assert.ok(
			exception.range === range && exception.version === version,
			`${path} declares "${range}" and the overrides force ${resolvedPath} to ${version}, but ` +
				`OUT_OF_RANGE_EXCEPTIONS["${key}"] reviewed "${exception.range}" forced to ${exception.version}. ` +
				'Review this mismatch and update the exception, or move the pin back into range.',
		);
	}
});

test('every out-of-range exception is still exercised', () => {
	// Guards the other direction: an exception that outlives its dependent's move into
	// range would pre-approve that exact mismatch if it ever came back unreviewed.
	const found = findOutOfRange();
	for (const [key, { range, version }] of Object.entries(OUT_OF_RANGE_EXCEPTIONS)) {
		assert.ok(
			found.some((f) => f.key === key && f.range === range && f.version === version),
			`OUT_OF_RANGE_EXCEPTIONS["${key}"] ("${range}" forced to ${version}) no longer matches an ` +
				'out-of-range override. Remove it, and drop the override too if nothing else needs it.',
		);
	}
});
