import { getSiteUrl } from "@/lib/siteUrl";
import type { MetadataRoute } from "next";

const base = getSiteUrl();

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/account", "/r/"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
