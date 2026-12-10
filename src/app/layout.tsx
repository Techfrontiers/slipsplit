import type { Metadata } from "next";
import { Noto_Sans_Thai, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const notoThai = Noto_Sans_Thai({
  variable: "--font-thai",
  subsets: ["thai"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "SlipSplit — Receipt Scanner, Bill Splitter & Expense Tracker",
  description:
    "Scan receipts and payment slips, split group bills with exact tax and service charge precision, minimize transfers, and track personal expenses.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${notoThai.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F7F8FA] text-slate-900">
        {children}
      </body>
    </html>
  );
}
