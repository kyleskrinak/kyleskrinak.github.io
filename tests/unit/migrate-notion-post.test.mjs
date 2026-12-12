import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  richTextToMarkdown,
  richTextToPlainText,
  plainTextTitle,
  plainTextDescription,
  requireDescription,
  plainTextCaption,
  extractTags,
  fenceFor,
  inlineCodeSpan,
  safeHttpUrl,
  escapeMarkdownText,
  slugifyStr,
  isYes,
  fetchContentAndImages,
  migrate,
} from '../../scripts/migrate-notion-post.mjs';

/** Build a minimal Notion rich-text token. */
const rt = (text, { bold, italic, code, href } = {}) => ({
  plain_text: text,
  href: href ?? null,
  annotations: { bold: !!bold, italic: !!italic, code: !!code },
});

describe('escapeMarkdownText', () => {
  it('escapes CommonMark inline special characters', () => {
    assert.equal(escapeMarkdownText('*bold* _em_ `code` [x] <tag> \\n'),
      '\\*bold\\* \\_em\\_ \\`code\\` \\[x\\] \\<tag\\> \\\\n');
  });

  it('leaves ordinary text untouched', () => {
    assert.equal(escapeMarkdownText('Rugged Rosaries are nice.'), 'Rugged Rosaries are nice.');
  });
});

describe('richTextToMarkdown', () => {
  it('renders unannotated plain text as-is', () => {
    assert.equal(richTextToMarkdown([rt('hello world')]), 'hello world');
  });

  it('wraps bold and italic text', () => {
    assert.equal(richTextToMarkdown([rt('bold', { bold: true })]), '**bold**');
    assert.equal(richTextToMarkdown([rt('italic', { italic: true })]), '*italic*');
  });

  it('escapes literal emphasis markers in unannotated text so they stay literal', () => {
    // A Notion author who typed a literal asterisk/underscore (not real
    // Notion bold/italic formatting) must not have it reinterpreted as
    // Markdown emphasis by the renderer.
    assert.equal(richTextToMarkdown([rt('*not bold* and _not italic_')]),
      '\\*not bold\\* and \\_not italic\\_');
  });

  it('escapes angle brackets so a Markdown parser does not read literal text as raw HTML', () => {
    const out = richTextToMarkdown([rt('<b>hi</b>')]);
    // No bare `<` or `>` survives unescaped (the escape set covers the
    // characters that open/close a tag, not every character a tag can
    // contain, so the slash in a closing tag stays as-is).
    assert.doesNotMatch(out, /(?<!\\)[<>]/);
    assert.equal(out, '\\<b\\>hi\\</b\\>');
  });

  it('escapes a literal backslash', () => {
    assert.equal(richTextToMarkdown([rt('C:\\path')]), 'C:\\\\path');
  });

  it('wraps inline code spans without escaping their content as Markdown', () => {
    // Code-span content is literal per CommonMark — markdown-significant
    // characters inside it must NOT also be backslash-escaped.
    assert.equal(richTextToMarkdown([rt('*a* _b_', { code: true })]), '`*a* _b_`');
  });

  it('renders a safe http(s) link with the destination in angle brackets', () => {
    const out = richTextToMarkdown([rt('site', { href: 'https://example.com/' })]);
    assert.equal(out, '[site](<https://example.com/>)');
  });

  it('drops the link wrapper for a non-http(s) href, keeping the escaped text', () => {
    const out = richTextToMarkdown([rt('*click*', { href: 'javascript:alert(1)' })]);
    assert.equal(out, '\\*click\\*');
  });

  it('escapes a literal "]" in link text so it cannot close the link-text slot early', () => {
    const out = richTextToMarkdown([rt('a[b]c', { href: 'https://example.com/' })]);
    assert.equal(out, '[a\\[b\\]c](<https://example.com/>)');
  });

  it('wraps a link destination containing ")" so it does not truncate the destination', () => {
    const out = richTextToMarkdown([rt('wiki', { href: 'https://en.wikipedia.org/wiki/Foo_(bar)' })]);
    assert.equal(out, '[wiki](<https://en.wikipedia.org/wiki/Foo_(bar)>)');
  });

  it('wraps a link destination containing whitespace', () => {
    const out = richTextToMarkdown([rt('doc', { href: 'https://example.com/a b' })]);
    // URL() normalizes the space to %20, so no literal whitespace remains,
    // but the destination is still wrapped defensively.
    assert.match(out, /^\[doc\]\(<https:\/\/example\.com\/a%20b>\)$/);
  });

  it('concatenates multiple rich-text tokens', () => {
    const out = richTextToMarkdown([rt('a '), rt('b', { bold: true }), rt(' c')]);
    assert.equal(out, 'a **b** c');
  });

  it('returns an empty string for null/undefined rich text', () => {
    assert.equal(richTextToMarkdown(null), '');
    assert.equal(richTextToMarkdown(undefined), '');
  });
});

describe('richTextToPlainText', () => {
  it('joins plain_text with no Markdown applied, even for annotated/linked tokens', () => {
    const out = richTextToPlainText([
      rt('*a* '),
      rt('b', { bold: true, href: 'https://example.com/' }),
    ]);
    assert.equal(out, '*a* b');
  });
});

describe('plainTextTitle', () => {
  const page = title => ({ properties: { Name: { title } } });

  it('collapses internal whitespace/newlines to single spaces', () => {
    const title = page([{ plain_text: 'Line one\nLine  two' }]);
    assert.equal(plainTextTitle(title), 'Line one Line two');
  });

  it('trims leading/trailing whitespace', () => {
    const title = page([{ plain_text: '  Spaced Title  ' }]);
    assert.equal(plainTextTitle(title), 'Spaced Title');
  });

  it('returns an empty string when the title property is missing', () => {
    assert.equal(plainTextTitle({ properties: {} }), '');
  });
});

describe('plainTextDescription', () => {
  it('collapses whitespace/trims, like plainTextTitle', () => {
    const page = { properties: { Description: { rich_text: [{ plain_text: '  A summary\nacross lines  ' }] } } };
    assert.equal(plainTextDescription(page), 'A summary across lines');
  });

  it('returns an empty string when the property is missing', () => {
    assert.equal(plainTextDescription({ properties: {} }), '');
  });
});

describe('requireDescription', () => {
  it('returns the cleaned description', () => {
    const page = { id: 'p1', properties: { Description: { rich_text: [{ plain_text: '  A summary\nacross lines  ' }] } } };
    assert.equal(requireDescription(page), 'A summary across lines');
  });

  it('throws, naming the page, when the property is missing', () => {
    // content.config.ts requires description; a post without one fails the
    // Astro build, so the migration stops before writing anything.
    assert.throws(() => requireDescription({ id: 'p1', properties: {} }), /Page p1 has an empty Description/);
  });

  it('throws on a whitespace-only property', () => {
    const page = { id: 'p1', properties: { Description: { rich_text: [{ plain_text: '   \n  ' }] } } };
    assert.throws(() => requireDescription(page), /empty Description/);
  });
});

describe('plainTextCaption', () => {
  it('collapses whitespace/trims, like plainTextTitle', () => {
    const page = { properties: { Caption: { rich_text: [{ plain_text: '  Photo by A. Uthor  ' }] } } };
    assert.equal(plainTextCaption(page), 'Photo by A. Uthor');
  });

  it('returns an empty string when the property is missing', () => {
    assert.equal(plainTextCaption({ properties: {} }), '');
  });

  it('returns an empty string for a whitespace-only property, not a non-empty string', () => {
    // content.config.ts declares caption with .min(1) — callers must treat
    // this the same as "missing" and omit the frontmatter key, or the
    // Astro build fails on an empty string.
    const page = { properties: { Caption: { rich_text: [{ plain_text: '   \n  ' }] } } };
    assert.equal(plainTextCaption(page), '');
  });
});

describe('extractTags', () => {
  it('maps multi_select options to trimmed name strings', () => {
    const page = { properties: { Tags: { multi_select: [{ name: ' react ' }, { name: 'astro' }] } } };
    assert.deepEqual(extractTags(page), ['react', 'astro']);
  });

  it('returns an empty array when the property is missing', () => {
    assert.deepEqual(extractTags({ properties: {} }), []);
  });
});

describe('fenceFor', () => {
  it('uses the minimum 3-backtick fence for code with no backticks', () => {
    assert.equal(fenceFor('const x = 1;'), '```');
  });

  it('uses a 4-backtick fence when the code contains a run of 3', () => {
    assert.equal(fenceFor('a ``` b'), '````');
  });

  it('uses a fence one longer than the longest backtick run', () => {
    assert.equal(fenceFor('a `````` b `` c'), '`'.repeat(7));
  });
});

describe('inlineCodeSpan', () => {
  it('wraps plain content in single backticks', () => {
    assert.equal(inlineCodeSpan('foo'), '`foo`');
  });

  it('uses a double-backtick fence when the content contains a single backtick', () => {
    assert.equal(inlineCodeSpan('a`b'), '``a`b``');
  });

  it('pads with a space when the content starts with a backtick', () => {
    assert.equal(inlineCodeSpan('`x'), '`` `x ``');
  });

  it('pads with a space when the content ends with a backtick', () => {
    assert.equal(inlineCodeSpan('x`'), '`` x` ``');
  });

  it('pads with a space when the content starts or ends with whitespace', () => {
    // The function adds its padding beside the content's own whitespace
    // and never merges the two. A CommonMark parser strips exactly one
    // padding space from each side, which leaves the original content
    // and its own space intact.
    assert.equal(inlineCodeSpan(' x'), '`  x `');
    assert.equal(inlineCodeSpan('x '), '` x  `');
  });

  it('does not pad ordinary content with no leading/trailing backtick or space', () => {
    assert.equal(inlineCodeSpan('x + y'), '`x + y`');
  });
});

describe('safeHttpUrl', () => {
  it('accepts http and https URLs', () => {
    assert.equal(safeHttpUrl('https://example.com/'), 'https://example.com/');
    assert.equal(safeHttpUrl('http://example.com/'), 'http://example.com/');
  });

  it('rejects javascript: and data: URLs', () => {
    assert.equal(safeHttpUrl('javascript:alert(1)'), null);
    assert.equal(safeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  });

  it('rejects malformed URLs', () => {
    assert.equal(safeHttpUrl('not a url'), null);
  });
});

describe('slugifyStr', () => {
  it('lowercases and hyphenates ASCII titles', () => {
    assert.equal(slugifyStr('Why I Recommend Rugged Rosaries'), 'why-i-recommend-rugged-rosaries');
  });
});

describe('isYes', () => {
  it('accepts y and yes in any case, with surrounding whitespace', () => {
    for (const answer of ['y', 'Y', 'yes', 'YES', 'Yes', '  yes  ', 'y\n']) {
      assert.equal(isYes(answer), true, `expected ${JSON.stringify(answer)} to confirm`);
    }
  });

  it('declines every other answer, an empty one included', () => {
    for (const answer of ['', '   ', 'n', 'no', 'N', 'ye', 'yess', 'yep', 'y y', undefined, null]) {
      assert.equal(isYes(answer), false, `expected ${JSON.stringify(answer)} to decline`);
    }
  });
});

describe('fetchContentAndImages', () => {
  const paragraph = (text) => ({
    type: 'paragraph',
    has_children: false,
    paragraph: { rich_text: [rt(text)] },
  });
  const image = (url, caption) => ({
    type: 'image',
    has_children: false,
    image: { type: 'external', external: { url }, caption: [rt(caption)] },
  });
  const fakeNotion = (blocks) => ({
    blocks: { children: { list: async () => ({ results: blocks, has_more: false }) } },
  });

  it('keeps the hero image out of the body and keeps later images in it', async (t) => {
    const png = await sharp({
      create: { width: 4, height: 4, channels: 3, background: '#808080' },
    }).png().toBuffer();
    t.mock.method(globalThis, 'fetch', async () => new Response(png));

    const { markdown, images } = await fetchContentAndImages(fakeNotion([
      paragraph('Intro.'),
      image('https://example.com/hero.jpg', 'Hero alt'),
      paragraph('Middle.'),
      image('https://example.com/second.jpg', 'Second alt'),
    ]), 'page-id');

    assert.deepEqual(
      images.map((img) => [img.name, img.alt]),
      [['image-1.webp', 'Hero alt'], ['image-2.webp', 'Second alt']],
    );
    assert.equal(markdown, 'Intro.\n\nMiddle.\n\n![Second alt](./image-2.webp)\n');
  });
});

describe('migrate', () => {
  const POST_DATE = '2026-12-11';
  const SITE_URL = 'https://example.com';
  const SLUG = `${POST_DATE}-throwaway-test`;
  const REL_DIR = `src/content/posts/${SLUG}/`;

  const readyPage = () => ({
    id: 'page-id',
    created_time: '2026-12-11T22:49:00.000Z',
    properties: {
      Name: { title: [rt('Throwaway Test')] },
      Description: { rich_text: [rt('A page for the migrate() tests.')] },
      Tags: { multi_select: [{ name: 'maintenance' }] },
      'Post URL': { url: null },
    },
  });

  // A fake Notion client that records each call. updatePage stands in for
  // pages.update, so a test can watch the update or make it fail.
  const fakeNotion = ({ updatePage = async () => ({}) } = {}) => {
    const calls = { query: [], blocks: [], update: [] };
    const notion = {
      dataSources: {
        query: async (args) => {
          calls.query.push(args);
          return { results: [readyPage()] };
        },
      },
      blocks: {
        children: {
          list: async (args) => {
            calls.blocks.push(args);
            return {
              results: [{
                type: 'paragraph',
                has_children: false,
                paragraph: { rich_text: [rt('Body text.')] },
              }],
              has_more: false,
            };
          },
        },
      },
      pages: {
        update: async (args) => {
          calls.update.push(args);
          return updatePage(args);
        },
      },
    };
    return { notion, calls };
  };

  // Each test gets its own temporary root with an empty posts directory,
  // and the run's console output stays out of the test report.
  const setup = async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'migrate-notion-post-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const blogDir = join(root, 'src/content/posts');
    await mkdir(blogDir, { recursive: true });
    t.mock.method(console, 'log', () => {});
    return { root, blogDir };
  };

  const run = (notion, dirs, answer, questions = []) => migrate({
    notion,
    dataSourceId: 'data-source-id',
    siteUrl: SITE_URL,
    ...dirs,
    ask: async (question) => {
      questions.push(question);
      return answer;
    },
    postDate: POST_DATE,
  });

  it('changes nothing in the repo or in Notion when the answer is no', async (t) => {
    const dirs = await setup(t);
    const { notion, calls } = fakeNotion();
    const questions = [];
    await run(notion, dirs, false, questions);

    assert.deepEqual(questions, ['Migrate this page? [y/N] ']);
    assert.deepEqual(await readdir(dirs.blogDir), []);
    assert.equal(calls.blocks.length, 0, 'no block reads after a no');
    assert.equal(calls.update.length, 0, 'no Notion update after a no');
  });

  it('writes the draft, then sets the Post URL and Status, when the answer is yes', async (t) => {
    const dirs = await setup(t);
    const indexPath = join(dirs.blogDir, SLUG, 'index.md');
    let indexExistedAtUpdate = false;
    const { notion, calls } = fakeNotion({
      updatePage: async () => {
        indexExistedAtUpdate = existsSync(indexPath);
        return {};
      },
    });
    await run(notion, dirs, true);

    const index = await readFile(indexPath, 'utf8');
    assert.match(index, /^title: Throwaway Test$/m);
    assert.match(index, /^pubDatetime: 2026-12-11T00:00:00\.000Z$/m);
    assert.match(index, /^draft: true$/m);
    assert.match(index, /^Body text\.$/m);
    assert.ok(indexExistedAtUpdate, 'the run writes the post before it updates Notion');
    assert.deepEqual(calls.update, [{
      page_id: 'page-id',
      properties: {
        'Post URL': { url: `${SITE_URL}/posts/${SLUG}/` },
        Status: { select: { name: 'in review' } },
      },
    }]);
  });

  it('keeps the post and names the folder to delete when the Notion update fails', async (t) => {
    const dirs = await setup(t);
    const { notion } = fakeNotion({
      updatePage: async () => {
        throw new Error('rate limited');
      },
    });

    await assert.rejects(run(notion, dirs, true), (err) => {
      assert.match(err.message, /the Notion update failed: rate limited/);
      assert.ok(err.message.includes(`Delete ${REL_DIR} before you run the command again.`));
      return true;
    });
    assert.ok(existsSync(join(dirs.blogDir, SLUG, 'index.md')));
  });
});
