import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk } from "next/font/google";
import Footer from "@/components/Footer";
import Nav from "@/components/Nav";
import "./globals.css";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600"], style: ["normal", "italic"], variable: "--font-hanken", display: "swap" });

const site = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "Stocktake · Is the treasury still there?", template: "%s · Stocktake" },
  description:
    "Stocktake sets what public SOL-treasury companies reported, in filings and the CoinGecko public treasury API, beside what the Solana chain shows at accounts they published or branded, and flags moves before the next filing.",
  openGraph: { type: "website", siteName: "Stocktake" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#0e0d0b", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={hanken.variable}>
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="" />
        {/* Gambetta is loaded from Fontshare; its licence does not allow shipping the files. */}
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=gambetta@400,500&display=swap" />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <Nav />
        {children}
        <Footer />
      </body>
    </html>
  );
}
