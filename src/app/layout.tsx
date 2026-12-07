import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Noto_Sans_TC } from "next/font/google";
import { cookies } from "next/headers";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { NavigationProgress } from "@/components/ui/navigation-progress";
import { Toaster } from "@/components/ui/sonner";
import {
  buildThemeInitScript,
  parseThemePreference,
  THEME_COOKIE_NAME,
} from "@/lib/theme";
import "./globals.css";

const notoSansTc = Noto_Sans_TC({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-sans-tc",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f5f0" },
    { media: "(prefers-color-scheme: dark)", color: "#141311" },
  ],
};

export const metadata: Metadata = {
  title: {
    default: "Tabi｜旅遊行程與票務中樞",
    template: "%s｜Tabi",
  },
  description: "協作式旅遊行程與票務中樞 — 登機證與實體行程本",
  applicationName: "Tabi",
  appleWebApp: {
    capable: true,
    title: "Tabi",
    statusBarStyle: "default",
  },
  openGraph: {
    title: "Tabi｜旅遊行程與票務中樞",
    description: "協作式旅遊行程與票務中樞 — 登機證與實體行程本",
    type: "website",
    locale: "zh_HK",
    siteName: "Tabi",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon/192", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-icon",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const initialTheme = parseThemePreference(
    cookieStore.get(THEME_COOKIE_NAME)?.value,
  );
  const initialDarkClass = initialTheme === "dark" ? " dark" : "";

  return (
    <html
      lang="zh-Hant"
      suppressHydrationWarning
      data-theme-preference={initialTheme}
      className={`${notoSansTc.variable} ${jetbrainsMono.variable}${initialDarkClass}`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: buildThemeInitScript() }}
        />
      </head>
      <body className="min-h-screen bg-background text-foreground font-sans antialiased">
        <ThemeProvider initialPreference={initialTheme}>
          <Suspense fallback={null}>
            <NavigationProgress />
          </Suspense>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
