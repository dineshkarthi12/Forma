import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "FORMA — Professional Creative Studio", template: "%s · FORMA" },
  description: "Photo editing, video editing, colour and AI tools for film studios, photographers and creative teams — on web, mobile and desktop.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#F7F9F8", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-bg text-text">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-toast focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-md">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
