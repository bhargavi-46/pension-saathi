import type { Metadata } from "next";
import { Fraunces, Mukta, Noto_Sans_Telugu, Noto_Serif_Devanagari } from "next/font/google";
import "./globals.css";

// Mukta: clean Devanagari + Latin UI font. Noto Sans Telugu for తెలుగు.
const mukta = Mukta({ subsets: ["devanagari", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-mukta", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-fraunces", display: "swap" });
const serifDeva = Noto_Serif_Devanagari({ subsets: ["devanagari"], weight: ["500", "600", "700"], variable: "--font-serif-deva", display: "swap" });
const telugu = Noto_Sans_Telugu({ subsets: ["telugu"], weight: ["400", "500", "600", "700"], variable: "--font-telugu", display: "swap" });

export const metadata: Metadata = {
  title: "Pension Saathi — Every rupee you're owed. Every door still open.",
  description:
    "A voice-first companion that helps Indian widows claim the pensions, insurance and family money they are owed — just by speaking.",
  openGraph: {
    title: "Pension Saathi",
    description:
      "The agent that finds every rupee a widow is owed — found by voice, in her own language, with her papers checked before the office.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${mukta.variable} ${telugu.variable} ${fraunces.variable} ${serifDeva.variable}`}>
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
