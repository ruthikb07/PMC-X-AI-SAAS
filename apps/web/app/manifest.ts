import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Construction OS",
    short_name: "Construction OS",
    description: "Project tasks, site reports and independent review.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f7fc",
    theme_color: "#25366d",
    icons: [
      { src: "/construction.png", sizes: "1024x1024", type: "image/png" },
    ],
  };
}
