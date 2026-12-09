export interface SampleSlipFixture {
  id: string;
  label: string;
  description: string;
  rawText: string;
}

export const SAMPLE_SLIPS: SampleSlipFixture[] = [
  {
    id: "thai-shabu-receipt",
    label: "Thai Shabu Restaurant Receipt",
    description: "Mixed dishes + 10% Service Charge + 7% VAT",
    rawText: [
      "TAX INVOICE (ABB)",
      "Kuro Shabu Siam",
      "Date: 09/12/2569 19:45",
      "Wagyu Shabu Set 600.00",
      "Matcha Latte 100.00",
      "Mango Bingsu 300.00",
      "Subtotal 1,000.00",
      "Service Charge 10% 100.00",
      "VAT 7% 77.00",
      "Grand Total ฿1,177.00",
    ].join("\n"),
  },
  {
    id: "thai-bank-slip",
    label: "Thai PromptPay Bank Slip",
    description: "K PLUS style transfer slip with Buddhist Era date",
    rawText: [
      "โอนเงินสำเร็จ",
      "9 ธ.ค. 69 12:18 น.",
      "ไปยัง: ร้านกาแฟอาราบิก้า สุขุมวิท",
      "จำนวนเงิน: 245.50 บาท",
      "ค่าธรรมเนียม: 0.00 บาท",
      "เลขที่รายการ: 014343121855992",
    ].join("\n"),
  },
  {
    id: "english-cafe-receipt",
    label: "English Cafe Receipt",
    description: "Simple itemized cafe receipt",
    rawText: [
      "Roast & Co. Coffee",
      "09 Dec 2026",
      "Iced Americano 95.00",
      "Butter Croissant 85.00",
      "Yuzu Soda 110.00",
      "Total THB 290.00",
    ].join("\n"),
  },
];
