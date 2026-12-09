import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { getSortedPosts } from "@/utils/getSortedPosts";
import { getPostUrl } from "@/utils/getPostPaths";
import config from "@/config";
import presentations from "@/data/presentations.json";

/**
 * Generates sitemap.xml containing only indexable pages.
 * Excludes pages with noindex directive (tags, categories, pagination, search, etc.)
 *
 * Pages it includes:
 * - Home page
 * - Static content pages (about, archives, lchf, stack, workflow, and presentations)
 * - Individual blog posts
 * - Presentation pages (/presentations/<id>/) and their HTML decks
 *
 * Pages it leaves out (each carries noindex):
 * - /tags/ and individual tag pages
 * - /categories/ and individual category pages
 * - /posts/ and pagination pages (/posts/2/, etc.)
 * - /search/
 * - /404/
 *
 * The sitemap emits `lastmod` only where a real modification date exists — that
 * is, for posts, from their own frontmatter. Stamping the build date on every
 * entry (the previous behaviour) told crawlers that all 65 URLs changed on every
 * deploy, which is both false and self-defeating: a feed where everything always
 * changes carries no signal about what actually did. Static pages, presentation
 * decks, and the downloadable files have no per-entry date to draw on, so they
 * omit the element rather than invent one. Omission is valid per the sitemaps.org
 * schema.
 */

// XML predefined entities. `new URL().href` percent-encodes most delimiters but
// leaves `&` intact, so one query-string URL would otherwise invalidate the whole
// document — a parse error takes the entire sitemap down, not just that entry.
const XML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

const escapeXml = (value: string) =>
  value.replace(/[&<>"']/g, char => XML_ENTITIES[char]);

/**
 * Returns a W3C datetime at day precision. The sitemaps.org schema accepts a full
 * datetime for `lastmod` and doesn't require day precision. A post's frontmatter
 * time-of-day tells a crawler nothing it can act on, and a coarser value avoids
 * implying churn finer than the content actually has.
 */
const isoDay = (date: Date) => date.toISOString().split("T")[0];

type SitemapEntry = { path: string; lastmod?: string };

export const GET: APIRoute = async ({ site }) => {
  // getSortedPosts applies postFilter, which excludes drafts and future-dated
  // posts, so scheduled posts can't appear in the sitemap before the pages they
  // point at exist.
  const posts = getSortedPosts(await getCollection("posts"));

  // Static indexable pages
  const staticPages: SitemapEntry[] = [
    { path: "" }, // Home page
    { path: "about/" }, // About page
    { path: "lchf/" }, // LCHF content page
    { path: "stack/" }, // Technology stack page
    { path: "workflow/" }, // Workflow page
    { path: "presentations/" }, // Presentations listing
  ];

  // Add archives when config.features.showArchives is on
  if (config.features.showArchives) {
    staticPages.push({ path: "archives/" });
  }

  // Individual blog posts (all indexable). getPostUrl is the same helper the RSS
  // feed and post links use, and it builds the URL from the slug path the
  // router uses. Building the URL by hand lets the sitemap and the router
  // disagree silently, which is how a sitemap starts advertising 404s.
  const postPages: SitemapEntry[] = posts.map(post => ({
    path: getPostUrl(post.id, post.filePath),
    lastmod: isoDay(post.data.modDatetime ?? post.data.pubDatetime),
  }));

  // Presentation HTML files (actual content, not directory pages)
  // These live in public/presentations/*.html, and the site serves them as
  // /presentations/*.html
  const presentationFiles: SitemapEntry[] = [
    "presentations/2019-Feb-SLG.html",
    "presentations/2019-drupalcon-drupal-8-multisite.html",
    "presentations/drupal-intro.html",
    "presentations/drupal-multisite-on-a-dime.html",
    "presentations/tts-profile-mgmt.html",
    "presentations/wohd.html",
    "presentations/code-presentation.html",
    "presentations/2026-02-22-squarespace-to-astro.html",
  ].map(path => ({ path }));

  // Downloadable archive artifact (the complete-archive PDF book). Indexable, so
  // crawlers can find the preservation copy. The sitemap leaves out the
  // /archive-book/ HTML page that generates it, because that page is noindex.
  const archiveFiles: SitemapEntry[] = [
    "blog-archive.pdf",
    "presentations-archive.pdf",
  ].map(path => ({ path }));

  // Presentation pages, one per presentations.json entry — the same data
  // src/pages/presentations/[id].astro builds its routes from.
  const presentationPages: SitemapEntry[] = presentations.map(pres => ({
    path: `presentations/${pres.id}/`,
  }));

  const entries = [
    ...staticPages,
    ...postPages,
    ...presentationPages,
    ...presentationFiles,
    ...archiveFiles,
  ];

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map(({ path, lastmod }) => {
    const loc = `    <loc>${escapeXml(new URL(path, site).href)}</loc>`;
    const mod = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : "";
    return `  <url>\n${loc}${mod}\n  </url>`;
  })
  .join("\n")}
</urlset>`;

  return new Response(sitemap, {
    headers: {
      "Content-Type": "application/xml",
    },
  });
};
