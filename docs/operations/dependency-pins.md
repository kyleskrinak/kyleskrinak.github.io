# Dependency Pins

> Part of the broader [Supply-Chain Security](./supply-chain.md) posture. This page covers **npm `overrides`** and the **direct dependencies that stay below their latest release**; that page covers the GitHub Actions and the Docker base image.

This site uses `package.json` `overrides` to pin specific transitive dependencies to exact versions. The pins exist to resolve open npm audit advisories without invoking `npm audit fix`, which would also drag in unrelated fresh releases.

## Current pins

| Package | Floor | Advisory | Severity |
|---|---|---|---|
| `fast-uri` | 3.1.9 | GHSA-q3j6-qgpj-74h6, GHSA-v39h-62p7-jpjc (path traversal, host confusion); GHSA-w74x-v6f9-j3xg, GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp (scheme spoofing, path equivalence, host confusion, and scheme injection) | high |
| `fast-xml-builder` | 1.1.7 | GHSA-5wm8-gmm8-39j9 (XML injection via unwanted quotes) | high |
| `fast-xml-parser` | 5.12.1 | GHSA-gh4j-gqv2-49f6 (XML comment / CDATA injection); GHSA-8r6m-32jq-jx6q (repeated DOCTYPE declarations reset the entity expansion limits); GHSA-474x-hrwr-fgx4 (quadratic CPU on unterminated stop-node tags); GHSA-7cfw-w2rf-f3jc (quadratic-time DoS in the validator's attribute scanner) | high |
| `fflate` (under `satori` only) | 0.7.5 | GHSA-px8p-9vwx-vf98 (`unzipSync` infinite loop on malformed ZIP64 archives) | moderate |
| `flatted` | 3.4.2 | GHSA-25h7-pfq9-p65f, GHSA-rf6f-7fwh-wjgh (DoS, prototype pollution) | high |
| `brace-expansion` | 5.0.6 | GHSA-jxxr-4gwj-5jf2 (DoS via large numeric range) | moderate |
| `js-yaml` | 4.3.1 | GHSA-5p4m-2wfm-xmqj (quadratic CPU consumption in `!!omap` resolution) | high |
| `js-yaml` (under `markdownlint-cli2` only) | none | none: holds `markdownlint-cli2` at the js-yaml 5.5.0 it declares; the advisory covers only 3.x and 4.x | — |
| `postcss` | 8.5.10 | GHSA-qx2v-qp2m-jg93 (XSS via stringify) | moderate |
| `postcss-selector-parser` (under `@tailwindcss/typography` only) | 6.1.5 | GHSA-rj75-hqrm-r3gf (quadratic-time CPU exhaustion in flat selector parsing) | moderate |

A new pin starts at the **oldest** version that resolves its advisories, which minimizes supply-chain exposure from fresh releases. The Floor column records that version. A pin can sit above its floor after a Renovate bump, or when a dependent's range requires a newer release: `fast-xml-parser` 5.12.1 declares `fast-xml-builder` `^1.3.2`.

### Per-pin API-risk notes

- **`brace-expansion`** — v5 is a recent major across the npm ecosystem (v5's API changes broke the long-stable v1/v2 lineage). Our pin is a patch bump within v5 (`5.0.5` → `5.0.6`), not a cross-major jump, because the dep tree was already resolving to v5 before the pin. The pin itself adds no consumer-side API risk. During quarterly review, verify no consumer in the tree has regressed to a v4 expectation.
- **`fast-uri`** — stays on the 3.x line because `ajv` 8, its only dependent, declares `^3.0.1`. 4.2.3 fixes the same advisories, but pinning it would force `ajv` out of range, so decline a Renovate PR that moves this pin to 4.x unless `ajv` itself moves.
- **`fflate`** — nested carve-out: `satori` 0.63.2 pins 0.7.3 exactly, so the override forces it out of range, and `OUT_OF_RANGE_EXCEPTIONS` records the reviewed reason. 0.7.5 is a patch release on the same line, and `satori`'s own `@shuding/opentype.js` already declares `^0.7.3`. `docx` resolves 0.8.3 on its own and sits outside the carve-out. Remove the override and its exception when `satori` unpins or moves past 0.7.4.
- **`js-yaml`** — two entries. The tree-wide pin covers `@astrojs/internal-helpers` (under `@astrojs/mdx`), whose `^4.3.0` still admits the vulnerable 4.3.0. `markdownlint-cli2` 0.24.1 pins js-yaml 5.5.0 exactly, and the nested carve-out matches it. Without the carve-out, the tree-wide pin drags `markdownlint-cli2` down to 4.x across a major boundary, which happened in 7568222 and made `npm ls` report ELSPROBLEMS. `tests/unit/overrides-integrity.test.mjs` fails if the carve-out disappears or leaves 5.x. When Renovate bumps `markdownlint-cli2`, move the carve-out to the js-yaml version the new release declares, and decline a Renovate PR that moves the carve-out to 4.x, as PR #372 did. Remove both entries when `@astrojs/internal-helpers` declares `^4.3.1` or later.
- **`postcss-selector-parser`** — nested carve-out: `@tailwindcss/typography` 0.5.20 pins 6.0.10 exactly, so the override forces it out of range, and `OUT_OF_RANGE_EXCEPTIONS` records the reviewed reason. 6.1.5 stays on the 6.x line the plugin targets. `eslint-plugin-astro` resolves 7.2.1 on its own and sits outside the carve-out. Remove the override and its exception when `@tailwindcss/typography` unpins or moves past 6.1.4.

## Deferred advisories

| Advisory | Affected chain | Why it stays |
|---|---|---|
| GHSA-48c2-rrv3-qjmp (yaml stack overflow on deeply nested collections) | `yaml-language-server` → `volar-service-yaml` → `@astrojs/language-server` → `@astrojs/check` | Fix requires `npm audit fix --force`, which downgrades `@astrojs/check` (breaking change). The vulnerable code runs only in IDE tooling, never in the build or on the site. |

## Held direct dependencies

| Package | Range | Blocker (checked 2026-11-02) | Upstream |
|---|---|---|---|
| `typescript` | `~6.0.3` | `typescript-eslint` and `@typescript-eslint/parser` 8.72.1 declare `typescript` `>=4.8.4 <6.1.0`; `@astrojs/check` 0.9.12 declares `^5.0.0 \|\| ^6.0.0`. Against 7.0.2, `npm ci` fails with ERESOLVE ([#273](https://github.com/kyleskrinak/kyleskrinak.github.io/pull/273)). | [typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940) |

- **The tilde matters.** `^6.0.3` admits 6.1 releases, which the `typescript-eslint` ceiling (`<6.1.0`) excludes. `~6.0.3` stays on 6.0.x.
- **Renovate won't announce TypeScript 7 support.** Closing #273 on 2026-08-11 made Renovate ignore every 7.x release, so the quarterly review checks the peer ranges instead. When both admit 7, tick #273's recreate box under "PR Closed (Blocked)" on the Renovate Dependency Dashboard, or bump `package.json` by hand. After a manual bump, Renovate resumes 7.x minor and patch updates.

## Operational notes

### Exact-version pins do not self-update
These pins carry no `^` or `~`, so `npm update` won't advance them. Someone must apply each future security patch by hand.

### Pins must stay inside their dependents' ranges
npm applies an override even when it violates the range a dependent declares, and `npm ls` reports the copy as "overridden", not "invalid". `tests/unit/overrides-integrity.test.mjs` fails on any such override unless `OUT_OF_RANGE_EXCEPTIONS` records a reviewed reason for it, along with the exact declared range and forced version that the reason covers. A pin bump or a dependent's range change under the same key fails again until someone reviews the new mismatch and updates the entry. The check exists because the `devalue` 5.x pin outlived Astro 7.4's move to `devalue` ^6.0.2 and broke Astro's content serializer without failing the build. PR #425 removed that pin, because Astro's own range excludes the advisory.

### Sibling packages must stay in sync
The same maintainer (`amitgupta`, NaturalIntelligence) co-releases `fast-xml-builder` and `fast-xml-parser`. When bumping one, bump both, and check that upstream still releases the new versions together.

### Review cadence
**Quarterly.** At each review:

1. Run `npm ls <pkg>` for each pinned package to confirm it is still in the dep tree and that the override is still load-bearing. If a pin no longer appears (or naturally resolves to a non-vulnerable version), see "When to remove a pin" below.
2. Run `npm view <pkg> versions --json` for each pinned package to see what newer versions are available.
3. For each advisory in the table above, check if a newer non-vulnerable version exists. If so, consider bumping the pin (preferring the oldest still-fixed version).
4. Run `npm audit` to see whether new advisories have surfaced, and add an override for each new advisory that needs one.
5. Run `npm audit signatures` to confirm registry signature integrity.
6. After any bump: `npm install`, `npm run build`, `npm run check:links`, and `npm run test:visual:docker`.
7. Re-evaluate the deferred `yaml` chain — when `@astrojs/check` ships a release that no longer pulls the vulnerable `yaml-language-server`, drop the deferral and update.
8. Re-check the TypeScript hold: run `npm view typescript-eslint peerDependencies` and `npm view @astrojs/check peerDependencies`. When both admit `typescript` 7, follow [Held direct dependencies](#held-direct-dependencies).
9. Review the CI and build pins outside Renovate (GitHub Action SHAs and the Docker base image) — Renovate skips them, and they don't update themselves. See [Supply-Chain Security → Manual pins](./supply-chain.md#manual-pins-outside-renovate).

### When to remove a pin
Remove a pin once the dependency tree resolves to a non-vulnerable version on its own (i.e., a parent package upgraded its dependency range). Verify by temporarily removing the override and running `npm install`, then `npm audit`. If audit stays clean, the pin is no longer load-bearing.

### Supply-chain hygiene in these pins
- `overrides` instead of `npm audit fix` — avoids pulling in unrelated fresh releases.
- A new pin starts at the oldest version that resolves its advisory, which limits exposure to fresh releases that fewer people have audited.
- An out-of-band check covered each new transitive package that the pins pull in (e.g., `@nodable/entities` via `fast-xml-parser`): it shares the parent's maintainer, has established adoption, and points to a real repository.
