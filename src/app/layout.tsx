import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./motion.css";

const rounded = localFont({
  src: "./fonts/pet-rounded.woff2",
  variable: "--title-face",
  weight: "800",
  display: "swap",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: { default: "PET", template: "%s · PET" },
  applicationName: "PET",
  appleWebApp: { title: "PET" },
  description: "和家人共用一张照护清单，记录宠物的每一天。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fdfaf7",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" className={rounded.variable}>
      <body>
        <div className="app-frame max-w-md mx-auto min-h-screen">{children}</div>
      </body>
    </html>
  );
}
