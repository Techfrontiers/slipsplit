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
  title: "SlipSplit — หารบิลจากสลิปและจดรายจ่ายอัตโนมัติ",
  description:
    "สแกนสลิปและใบเสร็จ หารค่าอาหารพร้อม Service Charge + VAT เป๊ะทุกสตางค์ ลดรอบโอนเงิน และบันทึกรายจ่ายส่วนตัวในที่เดียว",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="th"
      className={`${plusJakarta.variable} ${notoThai.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F7F8FA] text-slate-900">
        {children}
      </body>
    </html>
  );
}
