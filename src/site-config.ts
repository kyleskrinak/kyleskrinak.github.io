// Site-only constants that upstream AstroPaper's config has no key for.
// Theme settings live in astro-paper.config.ts; see UPSTREAM.md.

// Dedicated reply-by-email address, distinct from the resume's personal
// contactEmail. Read by ReplyViaEmail.astro.
export const BLOG_CONTACT_EMAIL = "muddles.jitter.2t@icloud.com";

// Web app manifest fields (src/pages/site.webmanifest.ts). name and
// description come from astro-paper.config.ts; short_name is the title so it
// can't drift from the brand name.
export const MANIFEST = {
  themeColor: "#0096ff",
  backgroundColor: "#ffffff",
  display: "standalone",
} as const;

// Wall-clock timezone for the site-only pages that print a date of their own:
// the stack page's build date and the archive PDF's post dates. The theme's
// config.site.timezone stays "UTC" because post dates sit at midnight UTC and
// would show a day early in America/New_York.
export const SITE_TIMEZONE = "America/New_York";

// Root-relative paths of the resume files, which one render writes at build
// time. Single source for the site code (download links, sitemap). The CI
// workflow stanzas (.github/workflows/*-deploy.yml "Ensure resume files" step
// and the S3 upload's excludes and content-typed copies) repeat these literals
// because workflows cannot import TS — keep them in sync when changing them.
export const RESUME_PDF_PATH = "/resume/kyle-skrinak-resume.pdf";
export const RESUME_DOCX_PATH = "/resume/kyle-skrinak-resume.docx";
export const RESUME_TXT_PATH = "/resume/kyle-skrinak-resume.txt";

// Open Graph card dimensions (1.91:1, the ratio scrapers crop to). Single
// source for every path that produces a social card: the Satori templates in
// src/utils/og-templates/ and the hero card in
// src/pages/posts/[...slug]/index.jpg.ts render at this size, and
// OgImageMeta.astro reports it to scrapers. HERO_IMAGE below takes its size
// from it too: 1.91:1 is the better-looking on-page hero.
//
// Changing this reaches further than social cards. Because HERO_IMAGE spreads
// it, a new ratio here also reshapes every on-page hero AND the printed hero in
// src/pages/archive-book.astro, whose page layout suits the current one, and it
// invalidates the visual baselines that show a hero. If a future social-card
// size should not move the hero, give HERO_IMAGE its own width/height instead of
// spreading this.
export const OG_IMAGE_SIZE = {
  width: 1200,
  height: 630,
} as const;

// Shared hero-image transform. Every consumer that renders a post hero passes
// this object, so the dimensions cannot drift between them. Astro names
// derivatives by hashing the transform params, so identical params resolve to
// the same generated file — the hero <Image> in PostHero.astro and the print
// hero in archive-book.astro share one asset. `position` is per-post
// (frontmatter `imagePosition`), so each call site passes it.
export const HERO_IMAGE = {
  ...OG_IMAGE_SIZE,
  quality: 85,
  format: "webp",
  fit: "cover",
} as const;
