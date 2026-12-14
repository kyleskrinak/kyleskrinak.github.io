import { test, expect } from '@playwright/test';
import { BASE_URL } from '../test-utils';

// Normalize base pathname to avoid double slashes (e.g., /site//tags/)
const basePathname = (() => {
	const rawPathname = new URL(BASE_URL).pathname;
	// When BASE_URL has no path (e.g. 'https://example.com'), URL.pathname is '/'
	// but we want to treat this as "no base path" so that resolveUrl('/foo')
	// becomes 'https://example.com/foo' and not 'https://example.com//foo'.
	if (rawPathname === '/') return '';
	// For non-root paths (e.g. 'https://example.com/site/'), strip a trailing slash
	// so that we can safely concatenate with effectivePath without creating '//'.
	return rawPathname.endsWith('/') ? rawPathname.slice(0, -1) : rawPathname;
})();

const resolveUrl = (path: string) => {
	const effectivePath = path.startsWith('/') ? path : `/${path}`;
	const fullPath = basePathname !== '' ? `${basePathname}${effectivePath}` : effectivePath;
	return new URL(fullPath, BASE_URL).toString();
};

const getRobotsMetaTag = async (page: import('@playwright/test').Page) => {
	const robotsTag = page.locator('meta[name="robots"]');
	const count = await robotsTag.count();

	if (count === 0) {
		return null;
	}

	if (count > 1) {
		throw new Error('Multiple robots meta tags found on page');
	}

	return await robotsTag.getAttribute('content');
};

test.describe('SEO Meta Tags - Robots Directives', () => {
	test.describe('System/Navigation Pages (should have noindex)', () => {
		test('tags index page has noindex,follow', async ({ page }) => {
			await page.goto(resolveUrl('/tags/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBe('noindex,follow');
		});

		test('individual tag pages have noindex,follow', async ({ page }) => {
			await page.goto(resolveUrl('/tags/ai/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBe('noindex,follow');
		});

		test('search page has noindex,follow', async ({ page }) => {
			await page.goto(resolveUrl('/search/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBe('noindex,follow');
		});

		test('pagination pages have noindex,follow', async ({ page }) => {
			// First page of paginated posts listing
			await page.goto(resolveUrl('/posts/'), { waitUntil: 'networkidle' });
			let robotsContent = await getRobotsMetaTag(page);
			expect(robotsContent, 'Expected /posts/ (first page) to have noindex,follow').toBe('noindex,follow');

			// Subsequent paginated page
			await page.goto(resolveUrl('/posts/2/'), { waitUntil: 'networkidle' });
			robotsContent = await getRobotsMetaTag(page);
			expect(robotsContent, 'Expected /posts/2/ to have noindex,follow').toBe('noindex,follow');
		});

	// NOTE: No test covers category pages, because no post names a category. The
	// template at src/pages/categories/[category].astro passes noindex={true}. Add
	// a test when a post names one.
	});

	test.describe('Functional Pages (should have noindex)', () => {
		test('404 page has noindex,follow', async ({ page }) => {
			await page.goto(resolveUrl('/404/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBe('noindex,follow');
		});
	});

	test.describe('Content Pages (should NOT have noindex)', () => {
		test('home page has no robots meta tag', async ({ page }) => {
			await page.goto(resolveUrl('/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBeNull();
		});

		test('blog posts have no robots meta tag', async ({ page }) => {
			// Test a blog post with past date for stability
			await page.goto(resolveUrl('/posts/2018-04-07-drupalcon-nashville-2018/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBeNull();
		});

		test('about page has no robots meta tag', async ({ page }) => {
			await page.goto(resolveUrl('/about/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBeNull();
		});

		test('presentations index has no robots meta tag', async ({ page }) => {
			await page.goto(resolveUrl('/presentations/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBeNull();
		});

		test('presentation pages have no robots meta tag', async ({ page }) => {
			await page.goto(resolveUrl('/presentations/wohd/'), { waitUntil: 'networkidle' });
			const robotsContent = await getRobotsMetaTag(page);

			expect(robotsContent).toBeNull();
		});
	});

	// Layout sets og:type and SiteHead the WebPage JSON-LD; PostLayout asks for
	// "article" and adds BlogPosting. A second og:type tag would lose to the
	// first, which Open Graph gives preference.
	test.describe('Open Graph type and JSON-LD', () => {
		const expectations = [
			{ path: '/posts/2018-04-07-drupalcon-nashville-2018/', ogType: 'article', ldType: 'BlogPosting' },
			{ path: '/', ogType: 'website', ldType: 'WebPage' },
			{ path: '/about/', ogType: 'website', ldType: 'WebPage' },
			{ path: '/tags/ai/', ogType: 'website', ldType: 'WebPage' },
		];

		for (const { path, ogType, ldType } of expectations) {
			test(`${path} has one og:type (${ogType}) and one JSON-LD block (${ldType})`, async ({ page }) => {
				await page.goto(resolveUrl(path), { waitUntil: 'networkidle' });

				const ogTypes = await page.locator('meta[property="og:type"]').evaluateAll(
					(tags) => tags.map((tag) => tag.getAttribute('content'))
				);
				expect(ogTypes, `og:type tags on ${path}`).toEqual([ogType]);

				const ldBlocks = await page.locator('script[type="application/ld+json"]').allTextContents();
				const ldTypes = ldBlocks.map((block) => JSON.parse(block)['@type']);
				expect(ldTypes, `JSON-LD @type values on ${path}`).toEqual([ldType]);
			});
		}
	});

	// A post shares a generated card that names its author: the hero card when it
	// has a hero, the title card otherwise. Other pages share the site card, which
	// carries no size or alt tags.
	test.describe('Social card', () => {
		const postCards = [
			{
				path: '/posts/2026-02-02-fun-at-scale/',
				card: '/posts/2026-02-02-fun-at-scale/index.jpg',
				alt: /^By Kyle Skrinak\. \S/,
			},
			{
				path: '/posts/2021-01-19-my-hero-karen/',
				card: '/posts/2021-01-19-my-hero-karen/index.png',
				alt: /\S, by Kyle Skrinak$/,
			},
		];

		const metaContents = (page: import('@playwright/test').Page, property: string) =>
			page.locator(`meta[property="${property}"]`).evaluateAll(
				(tags) => tags.map((tag) => tag.getAttribute('content'))
			);

		for (const { path, card, alt } of postCards) {
			test(`${path} shares ${card} with its size and alt text`, async ({ page }) => {
				await page.goto(resolveUrl(path), { waitUntil: 'networkidle' });

				const images = await metaContents(page, 'og:image');
				expect(images, `og:image tags on ${path}`).toHaveLength(1);
				expect(new URL(images[0]!).pathname).toBe(new URL(resolveUrl(card)).pathname);
				await expect(page.locator('meta[property="twitter:image"], meta[name="twitter:image"]')).toHaveAttribute('content', images[0]!);

				const ldJson = await page.locator('script[type="application/ld+json"]').textContent();
				expect(JSON.parse(ldJson!).image, `JSON-LD image on ${path}`).toBe(images[0]);

				expect(await metaContents(page, 'og:image:width')).toEqual(['1200']);
				expect(await metaContents(page, 'og:image:height')).toEqual(['630']);

				const alts = await metaContents(page, 'og:image:alt');
				expect(alts, `og:image:alt tags on ${path}`).toHaveLength(1);
				expect(alts[0]).toMatch(alt);
			});
		}

		for (const path of ['/', '/about/']) {
			test(`${path} shares the site card`, async ({ page }) => {
				await page.goto(resolveUrl(path), { waitUntil: 'networkidle' });

				const images = await metaContents(page, 'og:image');
				expect(images, `og:image tags on ${path}`).toHaveLength(1);
				expect(new URL(images[0]!).pathname).toBe(new URL(resolveUrl('/og.png')).pathname);
				expect(await metaContents(page, 'og:image:alt')).toEqual([]);
			});
		}
	});

	test.describe('Canonical URLs', () => {
		test('all pages have canonical URLs', async ({ page }) => {
			const pages = [
				'/',
				'/posts/',
				'/about/',
				'/tags/',
				'/search/',
				'/presentations/',
			];

			for (const pagePath of pages) {
				await page.goto(resolveUrl(pagePath), { waitUntil: 'networkidle' });

				const canonicalTag = page.locator('link[rel="canonical"]');
				const count = await canonicalTag.count();

				expect(count, `Expected exactly one canonical tag on ${pagePath}`).toBe(1);

				const href = await canonicalTag.getAttribute('href');
				expect(href, `Expected canonical href on ${pagePath} to be non-null`).not.toBeNull();

				// Verify canonical URL is a valid HTTPS URL (production)
				expect(href, `Expected canonical href on ${pagePath} to use HTTPS`).toMatch(/^https:\/\//);

				// Verify canonical URL path matches expected path
				const expectedUrl = resolveUrl(pagePath);
				const expectedUrlObj = new URL(expectedUrl);
				const canonicalUrlObj = new URL(href!);

				expect(
					canonicalUrlObj.pathname,
					`Expected canonical pathname to match ${expectedUrlObj.pathname} for ${pagePath}`
				).toBe(expectedUrlObj.pathname);

				// Verify canonical URL has a valid hostname (not localhost)
				expect(
					canonicalUrlObj.hostname,
					`Expected canonical URL to have production hostname for ${pagePath}`
				).not.toBe('localhost');

				// Verify canonical uses correct origin and path (production domain).
				// IMPORTANT: This constant hardcodes the domain, not a config value,
				// so a misconfigured build cannot make this test pass against itself.
				// If the production domain changes, update this constant.
				const expectedOrigin = 'https://kyle.skrinak.com';
				const expectedPath = pagePath.endsWith('/') ? pagePath : `${pagePath}/`;
				const expectedCanonicalUrl = `${expectedOrigin}${expectedPath}`;

				expect(
					href,
					`Expected ${pagePath} canonical URL to be ${expectedCanonicalUrl}`
				).toBe(expectedCanonicalUrl);
			}
		});
	});
});
