// src/pages/rss.xml.ts writes each post's author into the feed as raw XML, so it has
// to escape the name. Every real post carries the same plain name, so the built feed
// looks the same with or without the escape. This test runs the real route on one
// made-up post whose author holds every XML metacharacter.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DOMParser } from 'linkedom';

const AUTHOR = `Tom & "Jerry" <O'Neil>`;

const post = {
	id: 'made-up-post',
	filePath: 'src/content/posts/made-up-post/index.md',
	data: {
		title: 'Made-up post',
		description: 'A post that exists only in this test.',
		pubDatetime: '2026-01-01T00:00:00Z',
		author: AUTHOR,
	},
};
const config = {
	site: {
		title: 'Test site',
		description: 'A test feed.',
		url: 'https://example.com/',
		lang: 'en',
	},
};

const moduleUrl = source => `data:text/javascript,${encodeURIComponent(source)}`;

// Astro supplies `astro:content` at build time, and the next three import modules that
// only Astro supplies. Every other `@/` import loads the real file from src/.
const STAND_INS = {
	'astro:content': `export const getCollection = async () => [${JSON.stringify(post)}];`,
	'@/utils/getSortedPosts': 'export const getSortedPosts = posts => posts;',
	'@/utils/getPostPaths': 'export const getPostUrl = id => `/posts/${id}/`;',
	'@/config': `export default ${JSON.stringify(config)};`,
};

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (Object.hasOwn(STAND_INS, specifier)) {
			return { url: moduleUrl(STAND_INS[specifier]), shortCircuit: true };
		}
		if (specifier.startsWith('@/')) {
			const file = new URL(`../../src/${specifier.slice(2)}.ts`, import.meta.url);
			return nextResolve(file.href, context);
		}
		return nextResolve(specifier, context);
	},
});

const { GET } = await import('../../src/pages/rss.xml.ts');

describe('RSS feed author', () => {
	it('escapes the author, so a reader gets the name back unchanged', async () => {
		const xml = await (await GET()).text();
		const feed = new DOMParser().parseFromString(xml, 'text/xml');
		const creators = [...feed.getElementsByTagName('dc:creator')];

		assert.equal(creators.length, 1);
		assert.equal(creators[0].textContent, AUTHOR);
		// The parser forgives a bare "&", so check the raw text as well.
		assert.match(
			xml,
			/<dc:creator>Tom &amp; (?:"|&quot;)Jerry(?:"|&quot;) &lt;O(?:'|&apos;)Neil(?:>|&gt;)<\/dc:creator>/
		);
	});
});
