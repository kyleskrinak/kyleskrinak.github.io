# Upstream: AstroPaper

The site's theme is [AstroPaper](https://github.com/satnaing/astro-paper) by [Sat Naing](https://satnaing.dev) and [contributors](https://github.com/satnaing/astro-paper/graphs/contributors), under the MIT license in `LICENSE`. The site tracks upstream `main` with git merges, following upstream's own guide ("Updating AstroPaper using Git"). Issue #443 made the first merge. `git merge-base HEAD astro-paper/main` names the last upstream commit the site merged.

## Remote setup

```sh
git remote add astro-paper https://github.com/satnaing/astro-paper.git
git config remote.astro-paper.tagOpt --no-tags
git fetch astro-paper
```

The tag setting keeps upstream's tags out of the repo, so `git push --tags` can't publish them.

## Update procedure

On GitHub, Watch → Custom → Releases on `satnaing/astro-paper` announces each release, and Kyle starts an update when the notice arrives.

```mermaid
flowchart LR
  B0["Releases notice; Kyle starts the update"] --> B1["branch build/update-astro-paper off develop"]
  B1 --> B2["git pull --no-rebase --no-commit astro-paper main"]
  B2 --> B3["resolve by the conflict rules; name every hunk that undoes a site change, with upstream's stated reason"]
  B3 --> B4["set themeMergedVersion in stack.astro"]
  B4 --> B5["quality gates, drift check, and Lighthouse audit"]
  B5 --> B6["PR to develop, then the promotion PR, both with Create a merge commit"]
  B6 -.-> B7["offer a site fix upstream, only when Kyle starts it"]
```

1. `git fetch astro-paper`
2. `git log --oneline HEAD..astro-paper/main` lists the upstream commits the site hasn't merged yet. Read them with upstream's release notes.
3. From an up-to-date `develop`: `git checkout -b build/update-astro-paper`
4. `git pull --no-rebase --no-commit astro-paper main`
   - Resolve conflicts by the rules below.
   - Review every added path: `git diff --cached --name-status --diff-filter=A HEAD`. Remove each path rule 5 excludes.
   - Resolve a modify/delete conflict on a file the site dropped by keeping the deletion.
   - If git answers "refusing to merge unrelated histories", a squash merge broke the link to upstream. Stop. Don't add `--allow-unrelated-histories`.
5. Set `themeMergedVersion` in `src/pages/stack.astro` to the `version` in upstream's `package.json` at the merged commit: `git show astro-paper/main:package.json`. The stack page shows it next to the fork base, 5.5.1.
6. Run the quality gates in `CLAUDE.md`, the drift check below, and the [Lighthouse audit](docs/operations/maintenance.md#lighthouse-audit).
7. Merge the PR, and the promotion PR after it, with **Create a merge commit**. A squash or rebase merge drops upstream's commits from the site's history and breaks the next update.

### Conflict rules

1. **Upstream's method wins.** Where the site does the same job differently, the site's version goes. When a resolution undoes a site change, name it in the PR with upstream's stated reason and the site's commit.
2. **Site-only features stay, as marked overrides.** In an upstream file, a site feature goes in as a site-owned component that one added line includes; only attributes, such as microformat classes, go inline. Each override carries a `SITE-OVERRIDE: <what>` comment on the line above it and a row in the table below. Files without comment syntax get the row only.
3. **Values are the site's:** config values, title, socials, share networks, UI wording in `en.ts`, the home hero, and the OG card designs.
4. **Repo tooling stays the site's:** npm (not pnpm), `package.json` identity, and the README. `LICENSE` keeps upstream's MIT notice.
5. **Upstream's form and function land; its content never does:** demo posts and their images, `default-og.jpg`, the demo `about.md`, brand assets (`favicon.svg`, `astropaper-og.jpg`), pnpm files, `.github/`, `.vscode/`, `compose.yaml`, `cz.yaml`, `CHANGELOG.md`, and the Lighthouse SVG.

## Drift check

```sh
git diff --name-status astro-paper/main HEAD
git grep -n SITE-OVERRIDE -- . ':!*.md'
```

- Each `M` path has a row below.
- Each `D` path is a rule 5 exclusion.
- `A` paths are site-only files and need no row: the resume, presentations, stack, workflow, lchf, archive-book, and categories pages, the Jekyll `[year]` stubs, `sitemap.xml.ts`, `site.webmanifest`, `test-data.json`, and the components, scripts, and tests behind them.
- Every `SITE-OVERRIDE` marker has a row below.

## Rollback

Git still records a reverted merge as merged, so if someone reverts an update's merge, the next update starts by reverting that revert.

## Departures

| File | What | Why |
|---|---|---|
| `astro-paper.config.ts` | The site's values | Rule 3 |
| `astro.config.ts` | No `@astrojs/sitemap`; the site serves `/sitemap.xml` | Kyle, 2026-11-03: `@astrojs/sitemap` can only write `sitemap-index.xml` plus numbered files |
| `astro.config.ts` | `trailingSlash: "always"` | S3 and CloudFront directory URLs and canonicals |
| `astro.config.ts` | Markdown plugins: remarkResumeSections, remarkDirective with remarkCards, remarkFacets, and rehypeImageOptimization | Resume sections, `:::cards`, and facets are site-only content features |
| `astro.config.ts` | IBM Plex Mono, from local files, in the Fonts API list | The OG card designs; Google's copy lacks U+2011, which the home card sets |
| `astro.config.ts` | Sharp `limitInputPixels`, constrained responsive images, the site env schema, and `DISABLE_DEV_TOOLBAR` | Site build and deploy settings |
| `eslint.config.js` | `no-console` allowances; ignores `infra/cloudfront/.rollback/` | Site scripts write to the console; `.gitignore` excludes the rollback snapshots |
| `tsconfig.json` | `"types": ["node"]` | `Buffer` in the OG routes and `node:` modules in site code; TypeScript 6 no longer loads `@types/*` on its own |
| `package.json` | npm, the site's `name`, `version`, scripts, and dependencies; no `@astrojs/sitemap` | Rule 4; the sitemap row above |
| `README.md`, `.gitignore`, `CHANGELOG.md`, `Dockerfile`, `.dockerignore`, and `.vscode/extensions.json` | The site's own files | Rules 4 and 5 |
| `src/content.config.ts` | Site-only post fields (hero image, alt, caption, crop position, categories, source, and the `hideBio` switch), hero format rules and required alt text, and the resume's `pages` fields | Site-only features |
| `src/i18n/lang/en.ts` | "Revised on" | Rule 3 |
| `src/utils/getSortedPosts.ts` | Sorts by `pubDatetime`, not `modDatetime ?? pubDatetime` | Kyle, 2026-11-03: a revision never moves a post |
| `src/pages/rss.xml.ts` | Item date is `pubDatetime` | Kyle, 2026-11-03: a revision never re-dates a feed item |
| `src/pages/rss.xml.ts` | The author on each item (`dc:creator`) | Kyle, 2026-12-13: the feed names its author; AstroPaper has no setting for it |
| `src/components/Datetime.astro` | A revised post shows "<publish date> · Revised on: <revision date>", via `PublishedDate`; `flex-wrap`; `dt-published` or `dt-updated` | Kyle, 2026-11-03; microformats |
| `src/utils/getPostPaths.ts` | Drops the repeated directory of a co-located `foo/index.md` | Keeps `/posts/foo/`, not `/posts/foo/foo/` |
| `src/utils/slugify.ts` | "+" reads as "plus" (5ec6019) | Keeps the "Code+" tag at `/tags/code-plus/` |
| `src/pages/robots.txt.ts` | `robots.txt` names `/sitemap.xml` | The sitemap row above |
| `src/layouts/Layout.astro` | `<SiteHead />` (favicons, manifest, noindex, and `WebPage` JSON-LD on every page but a post), trailing-slash canonicals, `rel="sitemap"` to `/sitemap.xml`, and no `favicon.svg` link | Site-only features (`WebPage` JSON-LD: 5e70a37); rule 5 for the favicon. SiteHead needs `noindex`, `ogType`, and `image`, and upstream's Head slot receives only `title` and `description` |
| `src/layouts/Layout.astro`, `src/layouts/PostLayout.astro` | One `og:type` per page, from Layout's `ogType` prop; PostLayout passes `"article"` in place of a second `og:type` tag in the head slot | Open Graph gives the first of two tags preference, so upstream's post pages read as `website`; develop emitted one tag (5e70a37) |
| `src/custom/BodyEnd.astro`, `src/custom/PostEnd.astro` | The Cloudflare beacon in BodyEnd; the author bio, which a post drops with `hideBio: true`, and reply by email in PostEnd | Rule 1: upstream's slots for a site's own scripts and post footer (upstream PR 728) |
| `src/components/Header.astro` | About dropdown and Presentations link (`HeaderSiteNav`); the skip link moves with a transform, not `top` (cdaf43c) | Site-only pages; Lighthouse non-composited animation |
| `src/components/Breadcrumb.astro` | Underlined links (4fc1c51) | Lighthouse accessibility: links must not rely on color alone |
| `src/components/Footer.astro` | The author's name in the copyright line, with "All rights reserved." on its own line at every width; the "Social Links:" label (70a5e40) | Kyle, 2026-12-13: the second line keeps the social icons on one row; the site's wording |
| `src/components/Socials.astro` | `rel="me"` on every link | Profile verification |
| `src/components/Tag.astro` | `p-category` | Microformats |
| `src/pages/index.astro` | The author h-card (`HCard`), which holds the heading and the site's hero text, with upstream's RSS link beside the name; the author's name in the page title | Rule 5: upstream's is demo text; Kyle, 2026-12-13: the home page names its author |
| `src/pages/404.astro` | noindex,follow (871ac25); canonical points home (163b3ee) | SEO |
| `src/pages/posts/[...page].astro`, `src/pages/tags/index.astro`, `src/pages/tags/[tag]/[...page].astro`, `src/pages/search.astro` | noindex,follow (871ac25); the search hint names npm | SEO; rule 4 |
| `src/pages/posts/[...slug]/index.astro` | Hero image, a hero post's own OG card (`index.jpg.ts`) in place of `index.png`, the card's alt text, h-entry classes, the visible byline and the hidden h-entry identity (`PostIdentity`), reading time, and the heading anchors' `aria-label` (455c6e4) | Site-only features; the anchor's only child is `aria-hidden` |
| `src/pages/posts/[...slug]/_components/ShareLinks.astro` | `<NativeShare />`, the native Web Share button (f452f5b, #64), ahead of the network links; the button percent-encodes the page URL (70a5e40) | Kyle, 2026-11-03; the URL's own query string and fragment stay inside the share parameter |
| `src/pages/posts/[...slug]/_components/AdjacentPostNav.astro` | Prev/next titles in `text-accent`, not `text-accent/85` (4fc1c51) | Kyle, 2026-11-04: upstream's `/85` measures 4.12:1 dark and 4.15:1 light; WCAG AA needs 4.5:1 |
| `src/pages/posts/[...slug]/_components/BackToTopButton.astro` | Without the Popover API, the floating button drops its TOC attributes and label and scrolls to the top | Upstream's CSS hides the TOC panel in those browsers, such as Safari before 17, which leaves the button inert |
| `src/layouts/PostLayout.astro` | `<OgImageMeta />`, the size and alt text of a generated card, from the `ogImageAlt` prop | Site-only feature; upstream writes `og:image` alone |
| `src/pages/og.png.ts`, `src/pages/posts/[...slug]/index.png.ts` | The site's card designs (`src/utils/og-templates/`), which use IBM Plex Mono | Rule 3 |
| `src/pages/posts/[...slug]/index.jpg.ts` (site-only) | The card for a post with a hero: the hero above a strip with the author's name and the site's title | Rule 3; Kyle, 2026-12-13: a shared post names its author and keeps its art |
| `src/styles/global.css` | `.card-row` styles | The `:::cards` directive |
| `src/styles/global.css` | Callout title text in the foreground color; the icon keeps the callout color | Kyle, 2026-11-04: the obsidian theme's note title measures 3.32:1 dark and 4.25:1 light; WCAG AA needs 4.5:1 |
