"use client";

import { Analytics } from "@vercel/analytics/next";
import { usePathname } from "next/navigation";

export function SiteAnalytics() {
  const path = usePathname();
  if (path === "/admin" || path.startsWith("/admin/") || path === "/unsubscribe") return null;
  return <Analytics />;
}
