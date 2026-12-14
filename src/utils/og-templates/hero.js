import satori from "satori";
import config from "@/config";

// The name strip along the bottom of a hero post's social card. The route
// (src/pages/posts/[...slug]/index.jpg.ts) places it under the cropped hero,
// and passes in the strip's size and the IBM Plex Mono data.
export default async (post, { width, height, regularData, boldData }) => {
  return satori(
    {
      type: "div",
      props: {
        style: {
          background: "#000",
          color: "#fefbfb",
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
          padding: "0 40px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        },
        children: [
          {
            type: "span",
            props: {
              style: { fontSize: 52, fontWeight: 700 },
              children: `By ${post.data.author || config.site.author}`,
            },
          },
          {
            type: "span",
            props: {
              style: { fontSize: 34 },
              children: config.site.title,
            },
          },
        ],
      },
    },
    {
      width,
      height,
      embedFont: true,
      fonts: [
        {
          name: "IBM Plex Mono",
          data: regularData,
          weight: 400,
          style: "normal",
        },
        { name: "IBM Plex Mono", data: boldData, weight: 700, style: "normal" },
      ],
    }
  );
};
