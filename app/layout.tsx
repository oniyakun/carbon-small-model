import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { MotionProvider } from "@/components/Motion";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "碳基小模型｜100% 碳基参数，0% 硅基算力",
    template: "%s｜碳基小模型",
  },
  description:
    "最古老，也最新鲜的人工智能。由真实碳基小模型为你生成回答，支持文字、图片、绘画与语音消息。",
  applicationName: "碳基小模型",
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    locale: "zh_CN",
    siteName: "碳基小模型",
    title: "碳基小模型｜最古老，也最新鲜的人工智能",
    description: "100% 碳基参数，0% 硅基算力。今天想问点什么？",
  },
  twitter: {
    card: "summary",
    title: "碳基小模型｜最古老，也最新鲜的人工智能",
    description: "100% 碳基参数，0% 硅基算力。",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#171717",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" data-theme="dark" suppressHydrationWarning>
      <body>
        <MotionProvider>{children}</MotionProvider>
        <Analytics />
      </body>
    </html>
  );
}
