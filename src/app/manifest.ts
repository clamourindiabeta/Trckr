import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TRCKR",
    short_name: "TRCKR",
    description: "One calm place to plan any day of any year.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#F7F3EC",
    theme_color: "#47705A",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
