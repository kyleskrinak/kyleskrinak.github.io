import { visit } from "unist-util-visit";

// Transforms remark-directive `:::cards{.variant}` containers into card-row
// grids. A `---` (thematicBreak) inside the container separates the cards,
// so a card can't hold a thematic break of its own.
//
// Per-card slots (all optional):
//   - Media:  a leading image-only paragraph → <img class="card-media">, which
//             the plugin moves out of its paragraph to a direct child of the card.
//   - Title:  any `###` heading → <p class="card-title">. As a paragraph, the
//             title gets no heading id, so the post's table of contents skips it.
//   - Footer: a trailing emphasis-only paragraph → <figcaption class="card-footer">.
//             A card that holds ONLY one emphasized line stays body text.
// A card with a media or footer slot renders as <figure class="card">,
// otherwise <div class="card">. A card with only a media slot (no footer)
// renders as <figure> without <figcaption>; the <img> alt text labels the
// image content (not the <figure> itself). HTML5 accepts an unlabeled
// <figure>: the element requires no aria-label or figcaption.
//
// This plugin sets no `loading` or `decoding` attribute, because
// rehypeImageOptimization (src/lib/rehype-components.ts) adds them. Neither
// plugin sets `width` or `height` on a card image; the card CSS's
// `aspect-ratio: 1; width: 100%` reserves its space and prevents layout shift.

// Restricted safe subset of id syntax (not full HTML id validation — HTML
// ids don't actually require a leading letter). Non-empty, no whitespace,
// starts with a letter, and excludes values like "body" or "location" that
// would otherwise shadow global DOM-named properties (DOM clobbering).
const isSafeId = v =>
  typeof v === "string" &&
  /^[A-Za-z][\w-]*$/.test(v) &&
  !["body", "location", "documentElement", "head"].includes(v);

const isImageParagraph = n =>
  n.type === "paragraph" &&
  n.children.length === 1 &&
  n.children[0].type === "image";
const isFooterParagraph = n =>
  n.type === "paragraph" &&
  n.children.length === 1 &&
  n.children[0].type === "emphasis";

function buildCard(group) {
  const children = [...group];
  let hasMedia = false;
  let hasFooter = false;

  if (children[0] && isImageParagraph(children[0])) {
    const img = children[0].children[0];
    img.data ??= {};
    img.data.hProperties ??= {};
    img.data.hProperties.className = ["card-media"];
    children[0] = img;
    hasMedia = true;
  }

  for (const child of children) {
    if (child.type === "heading" && child.depth === 3) {
      child.type = "paragraph";
      delete child.depth;
      child.data ??= {};
      child.data.hName = "p";
      child.data.hProperties = {
        ...child.data.hProperties,
        className: ["card-title"],
      };
    }
  }

  const last = children.at(-1);
  if (last && last !== children[0] && isFooterParagraph(last)) {
    last.data ??= {};
    last.data.hName = "figcaption";
    last.data.hProperties = {
      ...last.data.hProperties,
      className: ["card-footer"],
    };
    hasFooter = true;
  }

  const isFigure = hasMedia || hasFooter;
  return {
    type: "cardsCard", // synthetic node; mdast-util-to-hast renders it via data.hName
    children,
    data: {
      hName: isFigure ? "figure" : "div",
      hProperties: { className: ["card"] },
    },
  };
}

export function remarkCards() {
  return tree => {
    visit(tree, "containerDirective", node => {
      if (node.name !== "cards") return;

      const groups = [[]];
      for (const child of node.children) {
        if (child.type === "thematicBreak") groups.push([]);
        else groups[groups.length - 1].push(child);
      }

      const attrs = node.attributes ?? {};
      const variant = (attrs.class ?? "").split(/\s+/).filter(Boolean);
      // Allowlist safe passthrough attributes; block event handlers, style, etc.
      const safeAttrs = Object.fromEntries(
        Object.entries(attrs).filter(
          ([k, v]) =>
            (k === "id" && isSafeId(v)) ||
            k.startsWith("data-") ||
            k.startsWith("aria-")
        )
      );
      node.data ??= {};
      node.data.hName = "div";
      node.data.hProperties = {
        ...safeAttrs,
        className: ["card-row", ...variant],
      };
      node.children = groups.filter(g => g.length).map(buildCard);
    });
  };
}
