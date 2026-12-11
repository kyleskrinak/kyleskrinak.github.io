#!/usr/bin/env node
/**
 * Migrate the oldest "ready to post" page in the Notion Blog Backlog
 * database into a new src/content/posts/<date>-<slug>/ directory.
 *
 * Usage:
 *   npm run migrate-notion-post
 *
 * Run it in a terminal, on any branch; it takes no arguments. It shows the
 * page it found and asks "Migrate this page? [y/N]". Any answer other than
 * y or yes ends the run, and nothing changes in the repo or in Notion. On a
 * yes, it writes the post with `draft: true`, then sets the page's Status to
 * "in review" and fills in its Post URL. It runs no git command.
 *
 * Env vars:
 *   NOTION_API_TOKEN                     required
 *   NOTION_BLOG_BACKLOG_DATA_SOURCE_ID   required
 *   SITE_URL                             optional; the Post URL's origin.
 *                                        Defaults to production; must be
 *                                        http(s). The script checks it
 *                                        before any Notion read.
 *
 * Exits 0 when no page has Status "ready to post", when the page already
 * has a Post URL or a post directory, and when the answer is no.
 *
 * Exits 1 when stdin isn't a terminal, because the prompt needs one; a
 * Claude Code session's shell has none. It also exits 1 when the page has
 * an empty Name or an empty Description. Neither failure writes a file, and
 * the page stays "ready to post", so the next run retries it once the field
 * holds text. Last, it exits 1 when the Notion update fails after the file
 * write, and the error names the directory to delete before a rerun.
 *
 * Exits 2 when it receives an argument.
 */
import { readdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { isEntryPoint } from './lib/entry-point.mjs';
import { stringify as stringifyYaml } from 'yaml';
import kebabcase from 'lodash.kebabcase';
import slugify from 'slugify';
import { Client } from '@notionhq/client';
import {
	SLUG_RE,
	DATE_PREFIX_RE,
	todayEasternDate,
	convertImageBuffer,
	createPostDirectory,
	writePostIndex,
} from './lib/post-scaffold.mjs';
import { resolveSiteUrl } from './lib/pdf-helpers.mjs';

const ROOT = process.cwd();
const BLOG_DIR = join(ROOT, 'src/content/posts');
const DATA_SOURCE_ID = process.env.NOTION_BLOG_BACKLOG_DATA_SOURCE_ID;

// Mirrors src/utils/slugify.ts's hybrid algorithm exactly. This file
// reimplements it in place of an import because scripts/ is plain Node ESM
// with no TS loader.
function hasNonLatin(str) {
	return /[^\x00-\x7F]/.test(str);
}
export function slugifyStr(str) {
	const normalized = str.replace(/\+/g, ' plus ');
	if (hasNonLatin(normalized)) {
		return kebabcase(normalized);
	}
	return slugify(normalized, { lower: true });
}

// The confirmation prompt's answer rule: y or yes, in any case, migrates the
// page. Every other answer, an empty one included, declines.
export function isYes(answer) {
	return /^(?:y|yes)$/i.test(String(answer ?? '').trim());
}

// Asks the question on the terminal and returns isYes(answer). Ctrl-C or
// Ctrl-D closes the interface before an answer arrives, and that counts as
// a no.
async function confirm(question) {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	const closed = new Promise(resolve => rl.once('close', () => resolve('')));
	try {
		return isYes(await Promise.race([rl.question(question).catch(() => ''), closed]));
	} finally {
		rl.close();
	}
}

export function plainTextTitle(page) {
	const richText = page.properties?.Name?.title ?? [];
	// Notion titles can contain soft line breaks; collapse all whitespace
	// (not just leading/trailing) so the confirmation prompt, the slug, and
	// the logs stay single-line and stable.
	return richText.map(t => t.plain_text).join('').replace(/\s+/g, ' ').trim();
}

function postUrlValue(page) {
	return page.properties?.['Post URL']?.url ?? null;
}

// Collapse-and-trim, which the plain-text property extractors below share.
// It mirrors plainTextTitle()'s whitespace handling so Description/Caption
// behave the same way a multi-line Notion title does.
function collapseWhitespace(s) {
	return s.replace(/\s+/g, ' ').trim();
}

export function plainTextDescription(page) {
	return collapseWhitespace(richTextToPlainText(page.properties?.Description?.rich_text));
}

// content.config.ts requires `description` (upstream AstroPaper's schema), so
// a post without one fails the Astro build. migrate() calls this before the
// prompt, any download, and any write, so a throw there ends the run before
// it writes a post that can't build.
export function requireDescription(page) {
	const description = plainTextDescription(page);
	if (!description) {
		throw new Error(
			`Page ${page.id} has an empty Description — the post schema requires one. ` +
			'Fill in Description in Notion; the page stays "ready to post", so the next run migrates it.',
		);
	}
	return description;
}

// Distinct from an image block's own Notion caption (which feeds `alt` —
// see fetchContentAndImages()): this is the page-level `Caption` property,
// which becomes the post's frontmatter `caption` field. content.config.ts
// declares `caption` with `.min(1)` — an empty string fails the Astro
// build, not just a missing key — so callers must omit the frontmatter key
// entirely when this returns ''.
export function plainTextCaption(page) {
	return collapseWhitespace(richTextToPlainText(page.properties?.Caption?.rich_text));
}

// Notion auto-creates new multi-select options on write with no
// case-insensitive dedup against existing ones ("react" and "React" become
// two separate options). This script doesn't handle that known limitation.
export function extractTags(page) {
	return (page.properties?.Tags?.multi_select ?? []).map(option => option.name.trim());
}

// Plain-text extraction that applies no Markdown formatting. Code block
// contents need it, since backticks/bold/link syntax would corrupt the code
// or break fence structure, and so does any value going into frontmatter,
// where Markdown has no place or would be unsafe.
export function richTextToPlainText(richText) {
	return (richText ?? []).map(t => t.plain_text).join('');
}

// A fixed triple-backtick fence breaks if the code itself contains a run of
// 3+ backticks (the fence would terminate early). Use a fence one backtick
// longer than the longest backtick run in the content, minimum 3.
export function fenceFor(code) {
	const runs = code.match(/`+/g) ?? [];
	const longest = runs.reduce((max, r) => Math.max(max, r.length), 0);
	return '`'.repeat(Math.max(3, longest + 1));
}

// Notion link hrefs are untrusted external input: reject anything that
// isn't http(s), so the script never emits a "javascript:"/"data:" URL into
// a generated post. Notion hrefs are always absolute (not repo-relative), so
// an http(s)-only allowlist doesn't risk breaking valid relative links.
export function safeHttpUrl(url) {
	try {
		const parsed = new URL(url);
		return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
	} catch {
		return null;
	}
}

// A fixed single-backtick wrapper breaks an inline code span if the text
// itself contains a backtick (e.g. a template literal). CommonMark code
// spans use a fence one backtick longer than the longest backtick run in
// the content, and pad with a space on each side when the content starts
// or ends with a backtick (or with whitespace, which would otherwise be
// ambiguous with the padding itself).
export function inlineCodeSpan(s) {
	const runs = s.match(/`+/g) ?? [];
	const longest = runs.reduce((max, r) => Math.max(max, r.length), 0);
	const fence = '`'.repeat(longest + 1);
	const needsPad = s !== '' && /^[`\s]|[`\s]$/.test(s);
	return needsPad ? `${fence} ${s} ${fence}` : `${fence}${s}${fence}`;
}

// Escapes CommonMark's inline special characters in literal text that is
// NOT already going through a code span (backticks delimit code spans, and
// the spec treats their content as literal, so inlineCodeSpan()
// handles that case on its own — running this over code-span content too
// would double-escape it). Without this, Notion text that merely *contains*
// markdown-significant characters — "*emphasis*" typed as literal text, a
// stray "_", a "[citation]", or a pasted "<tag>" — would reach the
// renderer, which would silently reinterpret it as Markdown/HTML instead of
// showing the literal characters the author typed.
export function escapeMarkdownText(s) {
	return s.replace(/[\\`*_[\]<>]/g, '\\$&');
}

export function richTextToMarkdown(richText) {
	return (richText ?? []).map(t => {
		let s = t.plain_text;
		if (t.annotations?.code) {
			s = inlineCodeSpan(s);
		} else {
			s = escapeMarkdownText(s);
			if (t.annotations?.bold) s = `**${s}**`;
			if (t.annotations?.italic) s = `*${s}*`;
		}
		if (t.href) {
			const safeHref = safeHttpUrl(t.href);
			// s can't prematurely close the Markdown link-text slot either
			// way: non-code tokens went through escapeMarkdownText() above
			// (including `]`), and inlineCodeSpan() wraps code-annotated
			// tokens as a backtick code span — CommonMark parses
			// code spans as atomic units before matching link brackets, so
			// a literal `]` inside one is inert. Wrap the destination in
			// angle brackets — CommonMark treats a bare destination as
			// ending at whitespace or an unbalanced `)`, both of which a
			// real URL can contain. writePostIndex() then runs Prettier,
			// which drops the brackets wherever the URL doesn't need them.
			if (safeHref) s = `[${s}](<${safeHref}>)`;
		}
		return s;
	}).join('');
}

async function fetchAllBlocks(notion, blockId) {
	const blocks = [];
	let cursor;
	do {
		const res = await notion.blocks.children.list({ block_id: blockId, start_cursor: cursor });
		blocks.push(...res.results);
		cursor = res.has_more ? res.next_cursor : undefined;
	} while (cursor);
	return blocks;
}

const SUPPORTED_BLOCK_TYPES = new Set([
	'paragraph', 'heading_1', 'heading_2', 'heading_3',
	'bulleted_list_item', 'numbered_list_item',
	'code', 'quote', 'divider', 'image',
]);

/**
 * Fetches page blocks and downloads every image into memory, converting
 * each to a WebP buffer. No filesystem write happens here: all Notion reads
 * complete before the file write step begins, so a failed fetch never leaves
 * a partial directory to clean up.
 */
export async function fetchContentAndImages(notion, pageId) {
	const blocks = await fetchAllBlocks(notion, pageId);
	const images = []; // { buffer, name, alt }
	const lines = [];
	let listCounter = 0;

	for (const block of blocks) {
		const type = block.type;
		if (!SUPPORTED_BLOCK_TYPES.has(type)) {
			lines.push(`<!-- MIGRATION: the script skipped an unsupported "${type}" block -->`, '');
			console.warn(`Unsupported block type "${type}": the script inserted a marker; review it by hand.`);
			listCounter = 0;
			continue;
		}

		if (type !== 'numbered_list_item') listCounter = 0;

		switch (type) {
			case 'paragraph':
				lines.push(richTextToMarkdown(block.paragraph.rich_text));
				break;
			case 'heading_1':
				lines.push(`# ${richTextToMarkdown(block.heading_1.rich_text)}`);
				break;
			case 'heading_2':
				lines.push(`## ${richTextToMarkdown(block.heading_2.rich_text)}`);
				break;
			case 'heading_3':
				lines.push(`### ${richTextToMarkdown(block.heading_3.rich_text)}`);
				break;
			case 'bulleted_list_item':
				lines.push(`- ${richTextToMarkdown(block.bulleted_list_item.rich_text)}`);
				break;
			case 'numbered_list_item':
				listCounter += 1;
				lines.push(`${listCounter}. ${richTextToMarkdown(block.numbered_list_item.rich_text)}`);
				break;
			case 'code': {
				const lang = block.code.language ?? '';
				// Plain text only — running code content through
				// richTextToMarkdown() would inject backticks/bold/link
				// syntax into the code and can break the fence itself.
				const code = richTextToPlainText(block.code.rich_text);
				const fence = fenceFor(code);
				lines.push(`${fence}${lang}\n${code}\n${fence}`);
				break;
			}
			case 'quote':
				lines.push(richTextToMarkdown(block.quote.rich_text).split('\n').map(l => `> ${l}`).join('\n'));
				break;
			case 'divider':
				lines.push('---');
				break;
			case 'image': {
				const img = block.image;
				const url = img.type === 'external' ? img.external.url : img.file.url;
				// Plain text, not Markdown — this value also lands in the
				// post's frontmatter `alt` field, where Markdown syntax
				// (links, formatting) would be invalid/unwanted.
				const captionText =
					richTextToPlainText(img.caption).replace(/\s+/g, ' ').trim() || `image ${images.length + 1}`;
				const res = await fetch(url);
				if (!res.ok) {
					throw new Error(`Failed to download Notion image (${res.status}): ${url}`);
				}
				const buffer = Buffer.from(await res.arrayBuffer());
				const webpBuffer = await convertImageBuffer(buffer);
				const outName = `image-${images.length + 1}.webp`;
				images.push({ buffer: webpBuffer, name: outName, alt: captionText });
				// The first image becomes the frontmatter hero (see migrate()),
				// which the post route renders above the body through
				// PostHero, so a body line for it would show the hero twice.
				// Later images stay in the body, as in new-post.mjs. The
				// `continue` also skips the block's trailing blank line below;
				// Notion image blocks carry no children for that check to miss.
				if (images.length === 1) continue;
				// Markdown image alt text follows the same inline-text grammar
				// as link text, so it needs the same escaping (not just `]`) —
				// the frontmatter `alt` field above intentionally stays plain.
				lines.push(`![${escapeMarkdownText(captionText)}](./${outName})`);
				break;
			}
		}
		if (block.has_children) {
			// fetchAllBlocks never fetches nested children (indented
			// sub-blocks: toggles, nested lists, callouts, etc.), because it
			// walks only the page's top-level block list, so flag the gap
			// instead of silently dropping the nested content.
			lines.push(`<!-- MIGRATION: the script left out the nested content under this ${type} block; review it in Notion -->`);
			console.warn(`Block "${type}" has nested children that the script didn't migrate. It inserted a marker; review it by hand.`);
		}
		lines.push('');
	}

	return { markdown: lines.join('\n').trim() + '\n', images };
}

// The folder guard below keys off slugStem (the title-derived slug with no
// date prefix), not the full date-prefixed slug — the slug embeds today's
// date, so a rerun on a later day for the same Notion page would otherwise
// derive a different slug and silently defeat the check.

async function directoryExistsForSlug(blogDir, slugStem) {
	const entries = await readdir(blogDir).catch(() => []);
	return entries.some(name => {
		const match = name.match(DATE_PREFIX_RE);
		return match ? match[2] === slugStem : name === slugStem;
	});
}

async function main() {
	if (process.argv.length > 2) {
		console.error(`This command takes no arguments; it received: ${process.argv.slice(2).join(' ')}`);
		process.exit(2);
	}

	// The y/N prompt needs a terminal. A Claude Code session's shell has
	// none, so this check also keeps a session from running the migration.
	// It runs before any Notion read.
	if (!process.stdin.isTTY) {
		console.error('This command asks for a y/N answer, so it needs a terminal. Run `npm run migrate-notion-post` in your own terminal.');
		process.exit(1);
	}

	if (!process.env.NOTION_API_TOKEN) {
		console.error('NOTION_API_TOKEN has no value. Export it in your shell, then run the command again.');
		process.exit(1);
	}
	if (!DATA_SOURCE_ID) {
		console.error('NOTION_BLOG_BACKLOG_DATA_SOURCE_ID has no value. Export it in your shell, then run the command again.');
		process.exit(1);
	}

	// The site origin for the Post URL. resolveSiteUrl() trims SITE_URL,
	// falls back to production, and throws on an invalid value, so it runs here,
	// before any Notion read or filesystem write.
	const siteUrl = resolveSiteUrl();

	await migrate({
		notion: new Client({ auth: process.env.NOTION_API_TOKEN }),
		dataSourceId: DATA_SOURCE_ID,
		siteUrl,
		root: ROOT,
		blogDir: BLOG_DIR,
		ask: confirm,
	});
}

// The run after main()'s startup checks. main() passes the Notion client,
// the terminal prompt, and the repo's paths; the unit tests pass a fake
// client, a scripted answer, and a temporary directory. postDate defaults to
// today's Eastern date, captured once per run, because a second
// todayEasternDate() call could return a different day if the run straddles
// Eastern midnight and desync the slug from pubDatetime and the Post URL.
export async function migrate({
	notion,
	dataSourceId,
	siteUrl,
	root,
	blogDir,
	ask,
	postDate = todayEasternDate(),
}) {
	const queryRes = await notion.dataSources.query({
		data_source_id: dataSourceId,
		filter: { property: 'Status', select: { equals: 'ready to post' } },
		sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
		page_size: 1,
	});

	if (queryRes.results.length === 0) {
		console.log('Nothing to migrate — no page has Status "ready to post".');
		return;
	}

	const page = queryRes.results[0];
	const title = plainTextTitle(page);
	if (!title) {
		throw new Error(`Page ${page.id} has an empty Name/title — the script can't derive a slug.`);
	}

	const slugStem = slugifyStr(title);
	const slug = `${postDate}-${slugStem}`;
	if (!SLUG_RE.test(slugStem)) {
		throw new Error(`Derived slug "${slug}" is invalid after slugifying title "${title}".`);
	}
	const postDir = join(blogDir, slug);
	const relDir = `${relative(root, postDir)}/`;
	const postUrl = `${siteUrl}/posts/${slug}/`;

	// Each guard stops a second migration of the same page.
	if (await directoryExistsForSlug(blogDir, slugStem)) {
		console.log(`src/content/posts/ already holds a directory for "${slugStem}", so the run stops. Delete that directory to migrate the page again.`);
		return;
	}
	const existingPostUrl = postUrlValue(page);
	if (existingPostUrl) {
		console.log(`Page "${title}" already has a Post URL (${existingPostUrl}), so the run stops. Clear the Post URL in Notion to migrate the page again.`);
		return;
	}

	// After the guards, so an already-migrated page still skips; before the
	// prompt and the block walk, so a missing Description costs no question
	// and no downloads.
	const description = requireDescription(page);

	console.log([
		'Oldest page with Status "ready to post":',
		`  Title:       ${title}`,
		`  Description: ${description}`,
		`  Created:     ${todayEasternDate(new Date(page.created_time))}`,
		`  Folder:      ${relDir}`,
		`  URL:         ${postUrl}`,
		'',
	].join('\n'));
	if (!(await ask('Migrate this page? [y/N] '))) {
		console.log('Stopped. The run changed nothing in the repo or in Notion.');
		return;
	}

	// All Notion reads (block walk + image downloads) complete, fully in
	// memory, before any filesystem write begins below.
	const { markdown, images } = await fetchContentAndImages(notion, page.id);

	await createPostDirectory(postDir, async (dir) => {
		for (const img of images) {
			await writeFile(join(dir, img.name), img.buffer);
		}

		const frontmatter = {
			title,
			pubDatetime: `${postDate}T00:00:00.000Z`,
			tags: extractTags(page),
			draft: true,
			description,
		};
		const caption = plainTextCaption(page);
		if (caption) {
			frontmatter.caption = caption;
		}
		if (images.length > 0) {
			frontmatter.image = `./${images[0].name}`;
			frontmatter.alt = images[0].alt;
		}

		const fm = stringifyYaml(frontmatter);
		const indexPath = await writePostIndex(dir, fm, `\n${markdown}`);
		console.log(`Created ${relative(root, indexPath)}`);
	});

	// The post directory exists from here on. When the update fails, the
	// page keeps Status "ready to post", and the folder guard above stops
	// every rerun until someone deletes the directory, so the error names it.
	try {
		await notion.pages.update({
			page_id: page.id,
			properties: {
				'Post URL': { url: postUrl },
				Status: { select: { name: 'in review' } },
			},
		});
	} catch (err) {
		throw new Error(
			`The script wrote ${relDir}, but the Notion update failed: ${err.message}\n` +
			`The page still has Status "ready to post". Delete ${relDir} before you run the command again.`,
		);
	}

	console.log([
		'',
		'Migrated the page. Its Notion Status now reads "in review", and its Post URL holds the URL below.',
		`Title:  ${title}`,
		`Folder: ${relDir}`,
		`URL:    ${postUrl}`,
	].join('\n'));
}

// Run main() only when Node runs this file directly, so other modules (e.g.
// tests/unit/migrate-notion-post.test.mjs) can import the functions above,
// migrate() included, without creating the Notion client or exiting the
// process.
if (isEntryPoint(import.meta.url)) {
	main().catch(err => {
		console.error(err.stack || err.message || err);
		process.exit(1);
	});
}
