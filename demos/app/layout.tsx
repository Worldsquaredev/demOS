import type { Metadata, Viewport } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import "./globals.css";
import "./styles/accessibility.css";
import { AppChrome } from "@/components/shell/app-chrome";
import { AuthProvider } from "@/components/auth-provider";
import { Providers } from "@/providers";
import { BadgeProvider } from "@/providers/badge-provider";
import { GoalsProvider } from "@/components/gamification/GoalsProvider";
import { MonitoringProvider } from "@/components/monitoring/monitoring-provider";
import { ServiceWorkerRegister } from "@/components/service-worker-register";

export const metadata: Metadata = {
  title: "demOS — Turn shared dreams into shared decisions",
  description:
    "A free tool for groups of every kind to propose, discuss, and decide together — an early preview built in the open.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8fd" },
    { media: "(prefers-color-scheme: dark)", color: "#070b1f" },
  ],
};

// Fonts load from Google Fonts via <link> (a CSS @import placed after the
// Tailwind layers is ignored by browsers). next/font is unavailable because
// the app compiles with Babel.
const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Seed the client session with the same callbacks the API routes use, so
  // session.user.id is present on first render (membership checks rely on it).
  const session = await getServerSession(authOptions);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={FONTS_URL} />
      </head>
      <body className="font-sans antialiased" data-mobile-ui-ready="true">
        <a href="#main-content" className="skip-to-content">
          Skip to content
        </a>
        <Providers session={session}>
          <AuthProvider>
              <BadgeProvider>
                <GoalsProvider>
                    <MonitoringProvider>
                      <AppChrome>{children}</AppChrome>
                      <ServiceWorkerRegister />
                    </MonitoringProvider>
                </GoalsProvider>
              </BadgeProvider>
          </AuthProvider>
        </Providers>
      </body>
    </html>
  );
}
