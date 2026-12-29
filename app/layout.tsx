import type { Metadata, Viewport } from "next";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import { MotionProvider } from "@/components/Motion";
import { PRODUCT_DESCRIPTION, PRODUCT_NAME } from "@/lib/config";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const title = `${PRODUCT_NAME}｜今天想问人类什么？`;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: title,
    template: `%s｜${PRODUCT_NAME}`,
  },
  description: PRODUCT_DESCRIPTION,
  applicationName: PRODUCT_NAME,
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    locale: "zh_CN",
    siteName: PRODUCT_NAME,
    title,
    description: PRODUCT_DESCRIPTION,
  },
  twitter: {
    card: "summary",
    title,
    description: PRODUCT_DESCRIPTION,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#181818",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" data-theme="dark" suppressHydrationWarning>
      <body>
        <MotionProvider>{children}</MotionProvider>
        <SiteAnalytics />
      </body>
    </html>
  );
}
