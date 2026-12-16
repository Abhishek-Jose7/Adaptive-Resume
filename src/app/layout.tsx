import type { Metadata, Viewport } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Analytics } from "@vercel/analytics/react";
import { PwaRegistrar } from "@/components/pwa/PwaRegistrar";
import {
  Instrument_Sans,
  DM_Mono,
  Newsreader,
  Caveat,
  Patrick_Hand,
} from "next/font/google";
import "./globals.css";

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-instrument",
  display: "swap",
});

const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-dm-mono",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["500"],
  style: ["italic"],
  variable: "--font-newsreader",
  display: "swap",
});

const caveat = Caveat({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-caveat",
  display: "swap",
});

const patrickHand = Patrick_Hand({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-patrick",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Adaptive Resume — One honest career. Every right version.",
  description:
    "Turn your real projects, internships and skills into a resume that speaks directly to every job—without inventing a single thing.",
  manifest: "/manifest.webmanifest",
  applicationName: "Adaptive Resume",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Adaptive Resume",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#10241c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider
      dynamic
      afterSignOutUrl="/"
      appearance={{
        variables: {
          colorPrimary: "#10241c",
          colorBackground: "#faf8f2",
          borderRadius: "0.25rem",
          fontFamily: "var(--font-instrument), 'Instrument Sans', sans-serif",
        },
        elements: {
          card: "border border-[rgba(16,36,28,0.17)] shadow-2xl rounded-lg bg-[#faf8f2]",
          headerTitle: "text-[#10241c] font-bold text-2xl tracking-tight",
          headerSubtitle: "text-[#425048] font-medium text-sm",
          formButtonPrimary:
            "bg-[#10241c] hover:bg-[#1f382e] text-[#eee9df] font-bold py-2.5 px-4 rounded transition-all shadow-sm hover:shadow-[4px_4px_0_#d8c49b]",
          formFieldInput:
            "border border-[rgba(16,36,28,0.17)] focus:border-[#a98452] focus:ring-2 focus:ring-[#a98452]/20 text-[#10241c] bg-white",
          footerActionLink: "text-[#a98452] hover:underline font-bold",
          identityPreviewText: "text-[#10241c] font-semibold",
          socialButtonsBlockButton:
            "border border-[rgba(16,36,28,0.17)] text-[#10241c] hover:bg-[#eee9df]/50 font-semibold",
        },
      }}
    >
      <html
        lang="en"
        className={`${instrumentSans.variable} ${dmMono.variable} ${newsreader.variable} ${caveat.variable} ${patrickHand.variable}`}
      >
        <body className="min-h-screen antialiased bg-[var(--cream)] text-[var(--ink)] font-sans">
          <PwaRegistrar />
          {children}
          <Analytics />
        </body>
      </html>
    </ClerkProvider>
  );
}
