import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "碳基小模型",
    short_name: "碳基模型",
    description: "100% 碳基参数，0% 硅基算力。",
    start_url: "/",
    display: "standalone",
    background_color: "#171717",
    theme_color: "#171717",
    orientation: "portrait-primary",
  };
}
