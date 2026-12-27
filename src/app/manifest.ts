import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PET · 家庭照护", short_name: "PET", lang: "zh-CN",
    description: "家人共用一张宠物照护清单。",
    id: "/", start_url: "/", scope: "/", display: "standalone",
    background_color: "#fdfaf7", theme_color: "#fdfaf7",
    icons: [
      { src: "/pet-192.png", sizes: "192x192", type: "image/png" },
      { src: "/pet-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
