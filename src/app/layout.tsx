import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Arinova WA — WhatsApp & Email Automation",
  description:
    "Self-hosted WhatsApp & Email bulk messaging, rotation templates, anti-ban delays, and WAHA session management.",
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full bg-neutral-50 font-sans text-neutral-900 transition-colors duration-200 dark:bg-[#111111] dark:text-neutral-100">
        {children}
      </body>
    </html>
  );
}
