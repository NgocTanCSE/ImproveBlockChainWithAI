import type { Metadata } from "next";
import "./globals.css";
import "@/styles/exchange.css";
import { Providers } from "@/app/providers";

export const metadata: Metadata = {
  title: "Blockchain AI Security | Anti-Fraud Detection System",
  description:
    "Advanced AI-powered blockchain security system for detecting money laundering, market manipulation, and scam patterns.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased bg-bg-primary text-text-primary selection:bg-[#FDE047]/20 selection:text-[#FDE047]">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
