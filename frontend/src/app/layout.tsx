import type { Metadata } from "next";
import "./globals.css";
import { ChildrenProvider } from "@/app/providerStub";

export const metadata: Metadata = {
  title: "Blockchain Risk Dashboard",
  description: "Advanced blockchain risk assessment dashboard for detecting suspicious wallets.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased bg-canvas text-phosphor selection:bg-hazard-glass/20 selection:text-hazard">
        <ChildrenProvider>{children}</ChildrenProvider>
      </body>
    </html>
  );
}
