import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

/** By Evil Martians, under the SIL Open Font License. */
const martian = localFont({ src: "./fonts/MartianMono-Variable.ttf", weight: "100 800", variable: "--font-martian", declarations: [{ prop: "font-stretch", value: "75% 112.5%" }] });

export const metadata: Metadata = {
  title: "Enten versenken",
  description: "90 Sekunden, acht Pfeile, ein Meer voller Badeenten.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de" className={martian.variable}>
      <body>{children}</body>
    </html>
  );
}
