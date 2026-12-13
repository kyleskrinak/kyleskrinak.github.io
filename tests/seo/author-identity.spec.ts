import { test, expect } from '@playwright/test';
import { BASE_URL } from '../test-utils';

// Mirrors the URL handling in seo-meta-tags.spec.ts: BASE_URL may carry a base path
// (e.g. https://example.com/site/), and URL.pathname reports '/' when it carries none.
const basePathname = (() => {
	const rawPathname = new URL(BASE_URL).pathname;
	if (rawPathname === '/') return '';
	return rawPathname.endsWith('/') ? rawPathname.slice(0, -1) : rawPathname;
})();

const resolveUrl = (path: string) => {
	const effectivePath = path.startsWith('/') ? path : `/${path}`;
	const fullPath = basePathname !== '' ? `${basePathname}${effectivePath}` : effectivePath;
	return new URL(fullPath, BASE_URL).toString();
};

/**
 * Two real posts stand in for the two branches of PostEnd.astro. Changing `hideBio`
 * in either one's front matter changes what this file proves:
 *
 *   POST_WITH_BIO     leaves `hideBio` unset
 *   POST_WITHOUT_BIO  sets `hideBio: true`
 */
const POST_WITH_BIO = '/posts/2026-07-19-funmaxxing/';
const POST_WITHOUT_BIO = '/posts/2019-10-31-lorraine-barbara-kubik-skrinak/';

// Both the byline and the bio link to About with rel="author". Only the bio puts a
// paragraph, the author note, right after its link. Matching that shape keeps these
// tests independent of the note's wording.
const AUTHOR_LINK = 'a[rel="author"]';
const BIO_NOTE = `${AUTHOR_LINK} + p`;
const REPLY_LINK = 'a[href^="mailto:"][href*="subject=Re"]';

test.describe('Post author bio', () => {
	test('a post shows the byline and the bio by default', async ({ page }) => {
		await page.goto(resolveUrl(POST_WITH_BIO), { waitUntil: 'networkidle' });

		await expect(page.locator(AUTHOR_LINK)).toHaveCount(2);
		await expect(page.locator(BIO_NOTE)).toHaveCount(1);
		await expect(page.locator(BIO_NOTE)).toBeVisible();
		await expect(page.locator(BIO_NOTE)).not.toBeEmpty();
	});

	test('hideBio drops the bio and keeps the byline and the reply link', async ({ page }) => {
		await page.goto(resolveUrl(POST_WITHOUT_BIO), { waitUntil: 'networkidle' });

		await expect(page.locator(BIO_NOTE)).toHaveCount(0);
		// The byline is the one author link left. The reply link shares the bio's slot,
		// so its presence shows that the slot rendered without the bio.
		await expect(page.locator(AUTHOR_LINK)).toHaveCount(1);
		await expect(page.locator(REPLY_LINK)).toHaveCount(1);
	});
});

const DUBLIN_CORE = 'http://purl.org/dc/elements/1.1/';

test.describe('RSS feed author', () => {
	// Every real post carries the same plain name, so the served feed can't show a
	// missing escape. tests/unit/rss-author.test.mjs covers that with a made-up post.
	test('every item names one author in the Dublin Core namespace', async ({ page, request }) => {
		const response = await request.get(resolveUrl('/rss.xml'));
		expect(response.ok()).toBeTruthy();

		// The browser's XML parser is strict: an undeclared `dc` prefix or an unescaped
		// character yields a parsererror document instead of items.
		const feed = await page.evaluate(
			({ xml, namespace }) => {
				const doc = new DOMParser().parseFromString(xml, 'application/xml');
				return {
					parseError: doc.querySelector('parsererror')?.textContent ?? null,
					items: Array.from(doc.querySelectorAll('item'), item => ({
						link: item.querySelector('link')?.textContent ?? '',
						creators: Array.from(
							item.getElementsByTagNameNS(namespace, 'creator'),
							creator => (creator.textContent ?? '').trim()
						),
					})),
				};
			},
			{ xml: await response.text(), namespace: DUBLIN_CORE }
		);

		expect(feed.parseError).toBeNull();
		expect(feed.items.length).toBeGreaterThan(0);
		for (const { link, creators } of feed.items) {
			expect(creators, `Expected one dc:creator on ${link}`).toHaveLength(1);
			expect(creators[0], `Expected a name in dc:creator on ${link}`).not.toBe('');
		}
	});
});
