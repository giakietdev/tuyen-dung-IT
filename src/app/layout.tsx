import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { RouteProgressBar } from "@/components/motion/route-progress-bar";
import { ServiceWorkerRegistrar } from "@/components/pwa/sw-registrar";
import { JobCompareProvider } from "@/features/jobs/components/job-compare-context";
import { APP_URL_DEFAULT } from "@/lib/constants";
import { sanitizeEnvString } from "@/lib/env";
import { t } from "@/lib/i18n";
import "./globals.css";

// Unified geometric-humanist typeface for Display & UI/Body: round bowls,
// generous counters, crisp Vietnamese diacritics from 12px to H1.
const plusJakartaSans = Plus_Jakarta_Sans({
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["vietnamese", "latin"],
  variable: "--font-jakarta",
  display: "swap",
});

// Technical monospace strictly for keyboard shortcuts, slugs, and code tokens.
const jetBrainsMono = JetBrains_Mono({
  weight: ["400", "500", "600", "700"],
  subsets: ["vietnamese", "latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

function resolveMetadataBase(): URL {
  const candidates = [
    sanitizeEnvString(process.env.NEXT_PUBLIC_APP_URL),
    sanitizeEnvString(process.env.APP_URL),
    APP_URL_DEFAULT,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || candidate.length === 0) {
      continue;
    }
    try {
      return new URL(candidate);
    } catch {
      continue;
    }
  }
  return new URL(APP_URL_DEFAULT);
}

const defaultTitle = `${t("common.brand")} — ${t("common.tagline")}`;
const defaultDescription = t("common.tagline");

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg?v=2", type: "image/svg+xml" },
      { url: "/favicon.ico?v=2", sizes: "any" },
      { url: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.ico?v=2"],
  },
  title: {
    default: defaultTitle,
    template: `%s | ${t("common.brand")}`,
  },
  description: defaultDescription,
  openGraph: {
    title: defaultTitle,
    description: defaultDescription,
    siteName: t("common.brand"),
    locale: "vi_VN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: defaultTitle,
    description: defaultDescription,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${plusJakartaSans.variable} ${jetBrainsMono.variable}`}
    >
      <body className="min-h-dvh bg-[var(--bg-canvas)] font-sans text-[var(--text-primary)]">
        <RouteProgressBar />
        <JobCompareProvider>{children}</JobCompareProvider>
        <ServiceWorkerRegistrar />
        <Toaster
          position="top-right"
          toastOptions={{
            classNames: {
              toast:
                "border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-raised)]",
              description: "text-[var(--text-secondary)]",
            },
          }}
        />
      </body>
    </html>
  );
}
