import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "网文写作工作台",
  description: "本地运行的网文写作平台 V1",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
