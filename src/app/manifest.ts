import type { MetadataRoute } from "next";

/** Lets the phone install the Studio to the home screen as an app (Add to Home screen). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Pocket Engineer Studio",
    short_name: "PE Studio",
    description: "Pocket Engineer content studio",
    start_url: "/studio",
    scope: "/",
    display: "standalone",
    background_color: "#101827",
    theme_color: "#101827",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
