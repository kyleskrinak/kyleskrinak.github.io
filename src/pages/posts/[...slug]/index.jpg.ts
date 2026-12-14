// The social card for a post with a hero: the hero above a strip that names the
// author and the site. A post without a hero shares index.png.ts's card, and a
// front matter `ogImage` replaces either one. The card is a JPEG because most
// heroes are paintings and photos, which take far more bytes as a PNG.
import type { APIRoute, InferGetStaticPropsType } from "astro";
import { getCollection } from "astro:content";
import { fontData, experimental_getFontFileURL } from "astro:assets";
import sharp from "sharp";
import { getFontPathByWeight } from "@/utils/getFontPathByWeight";
import { getPostSlug } from "@/utils/getPostPaths";
import { postFilter } from "@/utils/postFilter";
import heroOgTemplate from "@/utils/og-templates/hero";
import config from "@/config";
import { OG_IMAGE_SIZE } from "@/site-config";

const STRIP_HEIGHT = 96;

export async function getStaticPaths() {
  if (!config.features.dynamicOgImage) {
    return [];
  }

  const posts = await getCollection("posts").then(p =>
    p.filter(post => postFilter(post) && post.data.image && !post.data.ogImage)
  );

  return posts.map(post => ({
    params: { slug: getPostSlug(post.id, post.filePath) },
    props: post,
  }));
}

type Props = InferGetStaticPropsType<typeof getStaticPaths>;

export const GET: APIRoute<Props> = async ({ props, url }) => {
  if (!config.features.dynamicOgImage) {
    return new Response(null, { status: 404, statusText: "Not found" });
  }

  const { image, imagePosition } = props.data;

  // Astro sets `fsPath`, the source file's path, on the image at build time, but
  // its type for a collection image omits the field, so this checks for it.
  if (
    !image ||
    !("fsPath" in image) ||
    typeof image.fsPath !== "string" ||
    !image.fsPath
  ) {
    throw new Error(
      `Cannot find the hero image file for the post ${props.id}.`
    );
  }

  const fonts = fontData["--font-ibm-plex-mono"];
  const regularFontPath = getFontPathByWeight(fonts, 400);
  const boldFontPath = getFontPathByWeight(fonts, 700);

  if (regularFontPath === undefined || boldFontPath === undefined) {
    throw new Error("Cannot find the font path.");
  }

  const [regularData, boldData] = await Promise.all([
    fetch(experimental_getFontFileURL(regularFontPath, url)).then(res =>
      res.arrayBuffer()
    ),
    fetch(experimental_getFontFileURL(boldFontPath, url)).then(res =>
      res.arrayBuffer()
    ),
  ]);

  const { width, height } = OG_IMAGE_SIZE;
  const heroHeight = height - STRIP_HEIGHT;

  const strip = await heroOgTemplate(props, {
    width,
    height: STRIP_HEIGHT,
    regularData,
    boldData,
  });

  // rotate() applies the photo's EXIF orientation, and flatten() gives a
  // transparent hero the light theme's background, because JPEG has no alpha.
  const hero = await sharp(image.fsPath)
    .rotate()
    .flatten({ background: "#fefbfb" })
    .resize(width, heroHeight, {
      fit: "cover",
      position: imagePosition || "center",
    })
    .toBuffer();

  const jpgBuffer = await sharp({
    create: { width, height, channels: 3, background: "#000" },
  })
    .composite([
      { input: hero, left: 0, top: 0 },
      { input: Buffer.from(strip), left: 0, top: heroHeight },
    ])
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();

  return new Response(new Uint8Array(jpgBuffer), {
    headers: { "Content-Type": "image/jpeg" },
  });
};
