import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
// SITE-OVERRIDE: XML escaping, for dc:creator on each item.
import { escapeXml } from "@/utils/escapeXml";
import { getSortedPosts } from "@/utils/getSortedPosts";
import { getPostUrl } from "@/utils/getPostPaths";
import config from "@/config";

export async function GET() {
  const posts = await getCollection("posts");
  const sortedPosts = getSortedPosts(posts);

  return rss({
    title: config.site.title,
    description: config.site.description,
    site: config.site.url,
    // SITE-OVERRIDE: the Dublin Core namespace, for dc:creator on each item.
    xmlns: { dc: "http://purl.org/dc/elements/1.1/" },
    items: sortedPosts.map(({ data, id, filePath }) => ({
      link: getPostUrl(id, filePath, config.site.lang),
      title: data.title,
      description: data.description,
      // SITE-OVERRIDE: item date is the original publish date, not upstream's modDatetime ?? pubDatetime, so a revision never re-dates a feed item.
      pubDate: new Date(data.pubDatetime),
      // SITE-OVERRIDE: the post's author; RSS's own author element takes an email address.
      customData: `<dc:creator>${escapeXml(data.author)}</dc:creator>`,
    })),
  });
}
