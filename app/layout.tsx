import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RateCheck PK — USD, Crypto & Gold Rates in PKR",
  description:
    "Live USD, EUR, GBP, AED, SAR, Bitcoin, Ethereum, USDT and gold (per tola) rates in Pakistani Rupees, with a converter, charts and price alerts.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
