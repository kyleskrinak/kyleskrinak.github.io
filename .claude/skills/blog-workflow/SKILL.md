---
name: blog-workflow
description: The four-phase model for developing a blog post from idea to shipped piece, plus the Notion migration, hero-image conventions, per-platform social teaser register, and the supporting work every post ships with. Use when brainstorming, outlining, drafting, or reviewing a post for kyle.skrinak.com.
---

# Blog Post Workflow

Four phases, in order. Phase transitions are Kyle's call, not a fixed checkpoint — never advance on your own initiative.

## Phase One: Brainstorm

Kyle brings something he wants to explore. Ask sharp questions to help him think it through. No rush to conclusions, no drafting, and no outline. When the shape feels solid enough, he says so and you move on.

Before starting, check the Notion "Blog Backlog" database for this piece's existing entry rather than assuming a blank slate. The backlog tracks every idea by status (idea, drafting, ready to post, in review, and posted) with a next-action note and, once the migration runs, a Post URL. Each entry is a Notion page, and the draft grows in that page's body — no separate draft page, no child page. When a piece changes phase or ships, update its status and next action to match.

Once a draft reaches ready to post, Kyle runs `npm run migrate-notion-post` in his own terminal. The command waits for a y/N answer, so it needs a terminal, and a session can't run it. [migrate-notion-post.mjs](../../../scripts/migrate-notion-post.mjs) shows him the oldest ready-to-post entry. On his yes, it writes the post into `src/content/posts/` with `draft: true`, sets the entry's status to in review, and fills in its Post URL. His shell exports `NOTION_API_TOKEN` and `NOTION_BLOG_BACKLOG_DATA_SOURCE_ID`. A session then ships the post like one that `npm run new-post` scaffolded, and before it commits the post, it checks the text against the disclosure hook's private list.

`/brainstorm` is the entry point for this phase.

## Phase Two: Outline

Build the outline section by section, working through structure and order together. `/outline` implements this phase — use it rather than restating its rules.

## Phase Three: Section Drafting

Draft one section at a time. After each section, Kyle reviews and proposes tweaks; step through changes one at a time and never skip ahead. Stop after each change for direction.

- Ask clarifying questions when context is ambiguous.
- When Kyle is choosing language, present two to four options and give the reasoning for each.
- Read critically. Push back where logic limps and where the piece hasn't earned its assumptions. Argue the case when an edit regresses the piece.
- Do not re-raise settled passages or re-flag items you and Kyle already discussed.
- Apply changes without narrating tool commands.
- Do not stop after one task when more editorial notes remain.

## Phase Four: End-to-End Review

On request, fetch the document fresh and read it through for consistency, flow, grammar, and active voice throughout. No passive voice. Verify URLs and factual claims before they ship. `/review` and `/factcheck` implement this phase — use them rather than restating their rules.

Source verifiable claims; flag anything unverifiable. Prefer primary sources; note time-sensitive information.

This rule governs Phase Four only, not section drafting:

### What You Can Edit Directly
Only when Kyle explicitly asks ('apply grammar corrections'), fix grammar (typos, punctuation, and subject-verb agreement) and Markdown formatting.

## Post Files

- Each blog post is a directory, `src/content/posts/YYYY-MM-DD-lowercase-kebab-slug/index.md`, with its images beside that `index.md`; the post references each one as `./image.webp`.
- Scaffold with `npm run new-post -- <slug>`; add `--images <dir>` to convert a folder of images to WebP and co-locate them.

## Hero Images

Pre-1925 art in the US public domain. Dark, contemplative, atmospheric visual register. Caption format is artist, title, and year, then a dry personal caption that does not over-explain the connection to the piece.

## Supporting Work Every Post Ships With

- Title
- Hero image with caption
- Citations
- A PS where the post needs one
- A social teaser for each platform in the table below, in that platform's register
- A bio choice: the post ends with the short bio unless its front matter sets `hideBio: true`. Ask Kyle when the post is personal.

## Per-Platform Register for Teasers

A teaser is a short piece for one platform that links to the full post on kyle.skrinak.com. Every platform below gets a teaser, Substack included. Kyle never cross-posts: no platform gets a copy of the post.

| Platform | Register |
|---|---|
| Facebook | Enters through the personal, human door — the low-carb group register |
| LinkedIn | Leads with craft and stated claims, for skimmers |
| Substack | Runs truest to the reflective voice |

## Mistakes to Avoid

- Do not invent facts. Every fact comes from Kyle or from a source you can cite. Ask before writing in a detail that neither one gives.
- Do not overstate contrarian science. Know the difference between a mainstream-defensible claim and a minority-view claim that would undermine credibility.
- Do not presume motive when Kyle asks for analysis. Name what you are analyzing, not why you think it happened.
