import type { MetadataRoute } from "next";

/** Makes the site installable ("Install app" in Chrome, "Add to Home Screen" on iPhone). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Aashraya: PG and hostel manager",
    short_name: "Aashraya",
    description: "Residents, rooms, rent, staff and expenses for your PG or hostel, in one place.",
    start_url: "/?source=app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#FBFAF6",
    theme_color: "#1d382b",
    lang: "en-IN",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
