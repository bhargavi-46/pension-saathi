import type { Metadata } from "next";
import { Mukta, Noto_Sans_Telugu } from "next/font/google";
import "./globals.css";

// Mukta: clean Devanagari + Latin UI font. Noto Sans Telugu for తెలుగు.
const mukta = Mukta({ subsets: ["devanagari", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-mukta", display: "swap" });
const telugu = Noto_Sans_Telugu({ subsets: ["telugu"], weight: ["400", "500", "600", "700"], variable: "--font-telugu", display: "swap" });

export const metadata: Metadata = {
  title: "Pension Saathi — Every rupee she is owed",
  description:
    "A voice-first companion that helps Indian widows claim the pensions, insurance and family money they are owed — just by speaking.",
  openGraph: {
    title: "Pension Saathi",
    description:
      "The agent that finds every rupee a widow is owed — discovery, filing and tracking of government schemes, in her own language.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${mukta.variable} ${telugu.variable}`}>
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
