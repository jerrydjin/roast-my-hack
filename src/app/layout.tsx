import type { Metadata } from "next";
import { Anton, Archivo, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const anton = Anton({ variable: "--font-anton", weight: "400", subsets: ["latin"] });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "Cooked · bet on who wins the hackathon",
  description: "The AI says you're cooked. The room decides. Get your hackathon repo roasted, then bet on who wins.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${anton.variable} ${archivo.variable} ${serif.variable} h-full antialiased`}
    >
      <body className="paper flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
