import type { Metadata } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import type { ReactNode } from "react";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { PublicHeader } from "@/components/layout/public-header";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

/**
 * Typography (docs/blueprint/03-design-tokens.md): Inter for interface
 * text, Geist Mono for figures and contract references. Weights are
 * limited to 400, 500, 600 and 700.
 */
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-geist-mono",
  display: "swap",
});

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "RepWatch NG: Nigeria public money, tracked",
  description:
    "Budgets, FAAC allocations, contracts, projects and elected officials across Nigeria, each figure with its year, source and verification status.",
  openGraph: {
    type: "website",
    siteName: "RepWatch NG",
    title: "RepWatch NG: Nigeria public money, tracked",
    description:
      "Budgets, FAAC allocations, contracts, projects and elected officials across Nigeria, each figure with its year, source and verification status.",
    url: siteUrl,
    locale: "en_NG",
  },
  twitter: {
    card: "summary",
    title: "RepWatch NG: Nigeria public money, tracked",
    description:
      "Budgets, FAAC allocations, contracts, projects and elected officials across Nigeria, each figure with its year, source and verification status.",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-NG" className={`${inter.variable} ${geistMono.variable}`}>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <NuqsAdapter>
          <TooltipProvider>
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Skip to main content
            </a>
            <PublicHeader />
            <div id="main-content" tabIndex={-1} className="outline-none">
              {children}
            </div>
            <footer className="border-t border-border bg-surface">
              <div className="mx-auto w-full max-w-[1440px] space-y-2 px-6 py-8 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">RepWatch NG</p>
                <p>
                  Public budgets, allocations, contracts, projects and officials. Every figure
                  shows its period, source and verification status. FAAC figures are
                  intergovernmental transfers for the tier and period shown, not project budgets.
                </p>
                <p>
                  Boundary outlines: geoBoundaries gbOpen Nigeria (GRID3), Creative Commons
                  Attribution 4.0 International.
                </p>
              </div>
            </footer>
          </TooltipProvider>
        </NuqsAdapter>
      </body>
    </html>
  );
}
