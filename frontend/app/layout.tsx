import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="en">
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
