# Creating New Blog Posts

Quick cheat sheet for writing new blog posts in Astro.

## Workflow

```mermaid
flowchart LR
  P1["brainstorm, outline, draft, and review; Kyle calls each phase change"] --> P2{"draft where?"}
  P2 -- Notion --> P3["Status: idea, drafting, then ready to post"]
  P3 --> P4["next push to develop, or a manual dispatch: notion-migrate opens a PR to develop and sets Status to in review"]
  P2 -- repo --> P5["npm run new-post"]
  P5 --> P6["feature branch off develop and a PR to develop"]
  P7["revision: edit the post and set modDatetime"] --> P6
  P4 --> P8["review the PR, remove draft: true, and merge"]
  P6 --> P8
  P8 --> P9["promotion PR to main; the deploy rebuilds the blog archive PDF"]
  P9 --> P10["Kyle sets Status to posted and posts the teasers: Facebook, LinkedIn, and Substack"]
```

[Publishing a Post](#publishing-a-post) lists the repo path's steps, and [Drafting in Notion](#drafting-in-notion) covers the Notion path.

## File Location

Each post is a directory under **`src/content/posts/`** containing an `index.md` (or `index.mdx`) and any images the post uses:

```
src/content/posts/2026-01-20-my-first-astro-post/
├── index.md
└── hero.webp        # optional
```

## Slug Convention

Use this format for the directory name:
```
YYYY-MM-DD-post-slug
```

**Examples:**
- `2026-01-20-my-first-astro-post`
- `2026-01-15-a-great-day`
- `2026-01-10-learning-astro`

The directory name is the slug — it becomes part of the URL. For `2026-01-20-my-first-astro-post/index.md`:
- URL: `https://kyle.skrinak.com/posts/2026-01-20-my-first-astro-post/`

Slug must be lowercase letters, digits, and hyphens. Wrong case causes 404s on Linux CI even if macOS hides it locally.

## Scaffold with `npm run new-post`

The fastest way to create a new post is:

```bash
# Stub only
npm run new-post -- 2026-01-20-my-first-astro-post

# Stub plus images (converts JPG/PNG to WebP, max 1200px)
npm run new-post -- 2026-01-20-my-first-astro-post --images ~/Desktop/post-images
```

This creates the directory, writes `index.md` with a minimal frontmatter stub (`title`, today's UTC `pubDatetime`, empty `tags`, `draft: true`), and — with `--images` — copies/converts images into the post directory and wires the first one in as the hero. The stub has no `description`, which the schema requires, so add one before running `npm run dev` or a build. See [Image Workflow Guide](./images.md) for details.

## Drafting in Notion

Posts can also start as drafts in the Notion "Blog Backlog" database instead of a local scaffold. Use `npm run new-post` for a post you're writing directly in the editor; use Notion when you want to draft away from the repo (e.g. on mobile) and let automation open the PR for you.

The repo's `.mcp.json` registers the hosted Notion MCP server so an editor/agent working in this repo can browse and query the Blog Backlog database directly — it's contributor tooling, not something the migration workflow or scripts depend on.

The page's `Status` moves through five values: `idea`, `drafting`, `ready to post`, `in review`, and `posted`. The migration sets `in review`; you set the other four in Notion.

**Workflow:**

1. Draft the post as a page in the Blog Backlog database (duplicate the "Blog Post Template" page for the right shape). Fill in the `Description`, `Tags`, and `Caption` properties alongside the body — they map directly to the post's `description`, `tags`, and `caption` frontmatter fields.
2. When ready, set the page's `Status` to `ready to post`.
3. On the next push to `develop` (or a manual `workflow_dispatch` run), `.github/workflows/notion-migrate.yml` picks up the oldest `ready to post` page, converts it to `src/content/posts/YYYY-MM-DD-slug/index.md`, and opens a PR against `develop`. The workflow then sets the page's `Status` to `in review` and fills `Post URL` with the (future) live URL.
4. Review the PR like any other: check the converted content, add `:::cards` formatting for images if you want it (the migration doesn't add it — see [Card Grids](#card-grids)), and remove `draft: true` when the post is ready.
5. After the promotion PR merges and the post goes live, set the Notion page's `Status` to `posted` by hand. The automation never merges PRs or removes `draft: true` itself.

**Block conversion:** paragraphs, headings, bulleted/numbered lists, code blocks, quotes, dividers, and images convert automatically. Anything else (tables, embeds, columns, synced blocks) lands as an HTML comment marker (`<!-- MIGRATION: unsupported block "type" omitted -->`) in the generated Markdown — search for `MIGRATION:` in the PR diff and fill those sections in by hand. The migration doesn't fetch nested content (the blocks inside a toggle or callout, or a sub-list under another block) at all — a `<!-- MIGRATION: nested content under this ... block was omitted -->` marker flags it the same way; check the source page in Notion and add it manually.

**Frontmatter mapping:** `Description`, `Tags`, and `Caption` are Notion properties you fill in directly. `pubDatetime` is always the migration date (not editorial — there's no property for it), `alt` comes from the first image block's own Notion caption, and `image` is that same first image — you type none of these three into a property.

**Troubleshooting:**

- A workflow run with no output/no PR is a normal no-op — it means no page had `Status: ready to post` at push time, not a failure.
- If a page failed to migrate (check for a `Notion migration failed: <title>` GitHub issue, or the page's `Next Action` field), fix the underlying issue and re-trigger the workflow (`workflow_dispatch`, or another push to `develop`). The workflow skips the page as a no-op once it has a non-empty `Post URL`, a merged post directory already exists, or an open PR for it already exists (this last case prevents a duplicate PR if a previous run opened one but the Notion write-back step failed). You don't need to clear `Post URL` to retry after a failure, only to force a full re-migration of an already-completed page.

## Frontmatter (Metadata)

Every post needs frontmatter at the top. Copy this template:

```yaml
---
title: "Your Post Title Here"
description: "Brief description for search results and meta tags"
pubDatetime: 2026-01-20  # Publication date
modDatetime: 2026-01-20  # Optional: date of the last revision
image: ./post-image.webp  # Optional: featured image (in the post's directory)
alt: "Alt text for the image"  # Required with image
categories: ["astro", "blogging"]  # Optional: topic tags
---
```

## Frontmatter Fields Explained

### Required Fields

| Field | Example | Notes |
|-------|---------|-------|
| `title` | `"Learning Astro"` | Post title (appears in browser tab and listings) |
| `pubDatetime` | `2026-01-20T00:00:00.000Z` | Publication date. ISO 8601 or `YYYY-MM-DD`, unquoted. Drives sort order. A production build leaves out a post whose `pubDatetime` falls after the build day (UTC). |
| `description` | `"A beginner's guide to Astro"` | Search results and social meta use it. |

### Optional Fields

| Field | Example | Notes |
|-------|---------|-------|
| `modDatetime` | `2026-01-20T00:00:00.000Z` | Revision date. The post shows its publish date, then "Revised on:" and this date. Sort order and the RSS item date stay on `pubDatetime`. |
| `image` | `./my-image.webp` | Featured image. Also the default Open Graph card. |
| `alt` | `"A screenshot of code"` | Accessibility text. **Required** with `image`. |
| `caption` | `"Screenshot of the homepage"` | Optional caption that appears below the featured image. Accepts inline HTML (e.g. `<em>Title</em>`) and renders as HTML everywhere it appears, including the archive page. Author-controlled only — do not put user-supplied content here. |
| `ogImage` | `./social.webp` | Override: use different image for social sharing (defaults to `image`) |
| `categories` | `["astro", "web"]` | Topic categories for filtering |
| `tags` | `["astro", "tutorial"]` | Tags for filtering and discovery. A post without the field gets the `others` tag. |
| `draft` | `true` | When `true`, every build hides the post, `npm run dev` included. Default: published. |

## Complete Frontmatter Example

```yaml
---
title: "Building a Blog with Astro"
description: "Learn how to set up a fast, modern blog using Astro static site generator"
pubDatetime: 2026-01-20
modDatetime: 2026-01-21
image: ./astro-blog.webp
alt: "Astro logo and code editor"
categories: ["astro", "web development", "tutorial"]
---
```

## Post Content

After the closing `---` of frontmatter, write your post in **Markdown**:

```markdown
---
title: "Your Title"
description: "Your description"
pubDatetime: 2026-01-20
---

# Heading 1

This is a paragraph. You can use **bold**, *italic*, or `code`.

## Heading 2

- Bullet point 1
- Bullet point 2
- Bullet point 3

### Heading 3

1. Numbered point
2. Another point
3. Final point

[Link text](https://example.com)

![Image alt](./example.webp)
```

## Card Grids

Use the `:::cards` directive to render a responsive grid of cards. A `---` line inside the block separates cards. Note: the directive treats any `---` inside a card body as a card separator too, so card content can't hold a thematic break.

```markdown
:::cards{.testimonials}
![Alt text](/images/portrait.webp)

> Quote body text goes here.

*Footer text — renders as figcaption*

---

![Alt text](/images/portrait2.webp)

> Another quote.

*Second footer*
:::
```

**Per-card slots** (all optional):

| Slot | Syntax | Output |
|------|--------|--------|
| Media | Leading image-only paragraph | `<img class="card-media">`, which the directive moves up to a direct card child |
| Title | `###` heading | `<h3 class="card-title">`, which the TOC skips |
| Body | Any other content | The same content, unchanged |
| Footer | Trailing lone-emphasis paragraph (`*text*`) | `<figcaption class="card-footer">` |

A card with a media or footer slot renders as `<figure>`; otherwise `<div>`. A card consisting *only* of a single emphasized line stays body text; the directive doesn't promote it to the footer.

**Variants:** pass a CSS class via `{.variant}` (e.g. `:::cards{.testimonials}`, `:::cards{.supplements}`). The directive adds the class to the outer `div.card-row` for targeted styling. The site ships no built-in styles for variant classes — add your own CSS that targets `.card-row.testimonials` or `.card-row.supplements`.

## Adding Images

### Quick Reference

**Store images in:** the post directory, alongside `index.md`.

**Reference with relative path:** `./image-name.webp`.

**Preferred format:** WebP. The `npm run new-post --images <dir>` flow converts JPG/PNG to WebP automatically. For images you add manually, see the conversion snippets in the Image Workflow Guide.

**Featured image in frontmatter:**
```yaml
image: ./my-image.webp
alt: "Descriptive alt text"
```

**Inline image in content:**
```markdown
![Alt text](./my-image.webp)
```

### Complete Image Workflow

**See [Image Workflow Guide](./images.md)** for:
- The `npm run new-post` scaffold
- Per-post co-location pattern and gallery sub-directories
- MDX `<Image>` usage when you need width/height/figure markup
- Recommended dimensions, formats, and size targets
- Troubleshooting image issues

## Supported Markdown Features

### Code Blocks

````markdown
```javascript
function helloWorld() {
  console.log("Hello from Astro!");
}
```
````

Specify the language: `javascript`, `python`, `bash`, `html`, `css`, etc.

### Headings

```markdown
# H1 - Main title (don't use in posts, title is in frontmatter)
## H2 - Section heading
### H3 - Subsection
#### H4 - Sub-subsection
```

### Lists

Unordered:
```markdown
- Item 1
- Item 2
  - Nested item
```

Ordered:
```markdown
1. First
2. Second
3. Third
```

### Blockquotes

```markdown
> This is a blockquote.
> Can span multiple lines.
```

### Links

```markdown
[Link text](https://example.com)
[Internal link](/posts/another-post/)
```

### Code inline

```markdown
Use `backticks` for inline code
```

## Publishing a Post

### 1. Create the post

```bash
npm run new-post -- YYYY-MM-DD-slug
```

Then edit `src/content/posts/YYYY-MM-DD-slug/index.md`. Or, scaffold straight from a folder of images:

```bash
npm run new-post -- YYYY-MM-DD-slug --images ~/Desktop/post-images
```

### 2. Test locally

Remove `draft: true` first: a draft doesn't render, even in dev.

```bash
npm run dev
```

Visit `http://localhost:4321` and check your post appears:
- In the blog listing
- At the correct URL (`/posts/YYYY-MM-DD-slug/`)
- With correct formatting

### 3. Check for errors

Open DevTools (F12) and check:
- ✅ No console errors
- ✅ Images load correctly
- ✅ Links work
- ✅ Formatting looks right

### 4. Run tests (optional)

```bash
npm run test:console
```

### 5. Commit and open a PR

Create a feature branch off `develop`; `git switch -c` keeps your uncommitted post files. Push it, then open a PR to `develop`, which runs the CI checks; a promotion PR later carries the change to `main` and production.

```bash
git switch -c feature/your-post
git add src/content/posts/2026-01-20-your-post/
git commit -m "blog: Add new post about your topic"
git push -u origin HEAD
gh pr create --base develop --title "blog: Add new post about your topic"
```

## Common Mistakes

| Mistake | Fix |
|---------|-----|
| Wrong date format in slug | Use `YYYY-MM-DD` not `YY-M-D` |
| Wrong frontmatter format | Use YAML (colons, not equals) |
| Image path uses `../../assets/…` | Old layout. Use `./name.webp` — images co-locate in the post directory |
| Uppercase letters in slug | Slug must be lowercase. Wrong case 404s on Linux CI |
| Spaces in image filenames | Rename to `kebab-case.webp` — JS imports and URLs both fail otherwise |
| Missing `pubDatetime` or `description` | Required fields - the build fails without them |
| An `image` without `alt` | Schema rejects this. Add a descriptive `alt:` |
| Extra spaces in YAML | YAML is whitespace-sensitive - check indentation |

## Post Ideas

Posts you could write:

- Tech tutorials or how-tos
- Learning notes or reflections
- Project case studies
- Travel stories
- Book or article reviews
- Updates on what you're working on

See existing posts for examples of style and tone.

## Need Help?

- **Markdown syntax**: [CommonMark Spec](https://spec.commonmark.org/)
- **Astro docs**: [astro.build](https://astro.build/)
- **Image handling**: See [Image Workflow Guide](./images.md)
- **Existing posts**: Check `src/content/posts/` for reference

---

**Quick checklist before publishing:**
- [ ] Frontmatter has `title`, `pubDatetime`, and `description` (all required)
- [ ] Directory is `src/content/posts/YYYY-MM-DD-slug/`
- [ ] Images sit in the post directory, and the post references each one as `./name.webp`
- [ ] Every `image` has an `alt`
- [ ] You checked the post locally with `npm run dev`
- [ ] No console errors
- [ ] Links and images working
- [ ] You opened a PR to `develop` for review
