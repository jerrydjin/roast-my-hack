import type { Metadata } from "next";
import { Anton, Archivo, Source_Serif_4, UnifrakturCook } from "next/font/google";
import "./globals.css";

const anton = Anton({ variable: "--font-anton", weight: "400", subsets: ["latin"] });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], style: ["normal", "italic"] });
const blackletter = UnifrakturCook({ variable: "--font-unifraktur", weight: "700", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "The Daily Roast · Roast My Hack",
  description: "Get your hackathon repo roasted. Bet on who wins.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${anton.variable} ${archivo.variable} ${serif.variable} ${blackletter.variable} h-full antialiased`}
    >
      <body className="paper flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
