import type { ParsedSlipResult } from "@/lib/types";

const THAI_MONTHS: Record<string, number> = {
  "ม.ค.": 1,
  "ก.พ.": 2,
  "มี.ค.": 3,
  "เม.ย.": 4,
  "พ.ค.": 5,
  "มิ.ย.": 6,
  "ก.ค.": 7,
  "ส.ค.": 8,
  "ก.ย.": 9,
  "ต.ค.": 10,
  "พ.ย.": 11,
  "ธ.ค.": 12,
};

const ENG_MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const TOTAL_LINE_REGEX =
  /(?:\b(?:grand\s*total|net\s*total|total\s*due|total|amount)\b|ยอดสุทธิ|ยอดรวมทั้งสิ้น|ยอดรวม|จำนวนเงิน|รวมทั้งสิ้น|รวมเงิน)/i;

const SUMMARY_OR_META_REGEX =
  /(?:\b(?:subtotal|sub\s*total|service\s*charge|vat|tax|discount|change|cash|paid|promptpay|fee|ref\.?|transaction|balance|total)\b|ยอดย่อย|ค่าบริการ|ภาษี|ส่วนลด|เงินทอน|เงินสด|ค่าธรรมเนียม|เลขที่รายการ|รหัสอ้างอิง|ยอดสุทธิ|ยอดรวม|จำนวนเงิน|รวมทั้งสิ้น)/i;

const BOILERPLATE_HEADER_REGEX =
  /(?:tax\s*invoice|receipt|ใบเสร็จ|ใบกำกับภาษี|โอนเงินสำเร็จ|transfer\s*successful|e-slip|slip|promptpay|k\s*plus|scb\s*easy|krungthai|bangkok\s*bank|thank\s*you|welcome)/i;

const PAYEE_LINE_REGEX =
  /^(?:ไปยัง|ผู้รับเงิน|to|payee|merchant|ร้านค้า|ชื่อร้าน)(?:\s*[:\-]\s*|\s+)(.+)$/i;

function normalizeYear(rawYear: number): number {
  if (rawYear >= 2400) {
    // Buddhist Era (e.g. 2569 -> 2026)
    return rawYear - 543;
  }
  if (rawYear < 100) {
    // Two-digit year: 60..99 in Thai context is usually B.E. (e.g. 69 -> 2569 -> 2026)
    if (rawYear >= 60) {
      return 2500 + rawYear - 543;
    }
    return 2000 + rawYear;
  }
  return rawYear;
}

function formatIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (year < 2000 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Parses a money token (e.g. "฿1,250.50", "450 บาท", "THB 89.5") into integer minor units.
 */
export function parseMoneyToMinor(raw: string): number | null {
  const cleaned = raw
    .replace(/[฿$₹€,]/g, "")
    .replace(/\b(?:THB|USD|INR|EUR)\b/gi, "")
    .replace(/บาท/g, "")
    .trim();

  if (!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }

  const negative = cleaned.startsWith("-");
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [majorPart = "0", minorPart = ""] = unsigned.split(".");
  const major = Number.parseInt(majorPart, 10);
  const minor = Number.parseInt(minorPart.padEnd(2, "0").slice(0, 2), 10);

  if (Number.isNaN(major) || Number.isNaN(minor)) return null;
  const total = major * 100 + minor;
  return negative ? -total : total;
}

/**
 * Extracts the first plausible date from receipt or bank slip text in YYYY-MM-DD format.
 * Handles ISO, DD/MM/YYYY, Buddhist Era (2569 -> 2026), Thai short months, and English short months.
 */
export function extractDateIso(text: string): string | null {
  // 1. ISO YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2}|25\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (isoMatch) {
    const y = normalizeYear(Number.parseInt(isoMatch[1]!, 10));
    const m = Number.parseInt(isoMatch[2]!, 10);
    const d = Number.parseInt(isoMatch[3]!, 10);
    return formatIsoDate(y, m, d);
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY (including B.E. 2569)
  const dmyMatch = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (dmyMatch) {
    const d = Number.parseInt(dmyMatch[1]!, 10);
    const m = Number.parseInt(dmyMatch[2]!, 10);
    const y = normalizeYear(Number.parseInt(dmyMatch[3]!, 10));
    return formatIsoDate(y, m, d);
  }

  // 3. Thai short month: e.g., "9 ธ.ค. 69" or "09 ธ.ค. 2569"
  const thaiMonthKeys = Object.keys(THAI_MONTHS)
    .map((k) => k.replace(/\./g, "\\."))
    .join("|");
  const thaiDateRegex = new RegExp(
    `(\\d{1,2})\\s*(${thaiMonthKeys})\\s*(\\d{2,4})`,
  );
  const thaiMatch = text.match(thaiDateRegex);
  if (thaiMatch) {
    const d = Number.parseInt(thaiMatch[1]!, 10);
    const m = THAI_MONTHS[thaiMatch[2]!] ?? 0;
    const y = normalizeYear(Number.parseInt(thaiMatch[3]!, 10));
    return formatIsoDate(y, m, d);
  }

  // 4. English short month: e.g., "09 Dec 2026"
  const engMatch = text.match(
    /\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?,?\s+(\d{2,4})\b/i,
  );
  if (engMatch) {
    const d = Number.parseInt(engMatch[1]!, 10);
    const m = ENG_MONTHS[engMatch[2]!.toLowerCase().slice(0, 3)] ?? 0;
    const y = normalizeYear(Number.parseInt(engMatch[3]!, 10));
    return formatIsoDate(y, m, d);
  }

  return null;
}

function extractLastMoneyInLine(line: string): { amountMinor: number; rawToken: string } | null {
  const matches = [
    ...line.matchAll(/(?:[฿$₹€]\s*|THB\s*)?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?(?:\s*บาท)?/gi),
  ];
  for (let i = matches.length - 1; i >= 0; i--) {
    const rawToken = matches[i]?.[0] ?? "";
    // Skip obvious 4-digit years or ref numbers without decimals unless currency symbol/unit is present
    const hasCurrencyOrDecimal =
      /[฿$₹€.]|THB|บาท/i.test(rawToken) || rawToken.includes(",");
    const parsed = parseMoneyToMinor(rawToken);
    if (parsed !== null && parsed > 0) {
      if (!hasCurrencyOrDecimal && parsed >= 190000 && parsed <= 260000) {
        continue;
      }
      return { amountMinor: parsed, rawToken };
    }
  }
  return null;
}

function extractMerchant(lines: string[]): string {
  // First check explicit Payee/To/Merchant lines (common on bank slips)
  for (const line of lines) {
    if (SUMMARY_OR_META_REGEX.test(line)) continue;
    const payeeMatch = line.match(PAYEE_LINE_REGEX);
    if (payeeMatch?.[1]) {
      const candidate = payeeMatch[1].trim();
      if (candidate.length >= 2) return candidate;
    }
  }

  // Otherwise take the first non-boilerplate, non-numeric, non-date header line
  for (const line of lines.slice(0, 5)) {
    if (BOILERPLATE_HEADER_REGEX.test(line)) continue;
    if (/^\d+[\s/:.-]+\d+/.test(line)) continue;
    if (extractDateIso(line) !== null) continue;
    if (SUMMARY_OR_META_REGEX.test(line)) continue;
    if (line.length >= 2) return line;
  }

  return "Unknown Merchant";
}

/**
 * Deterministically parses Thai/English receipt or bank transfer slip text
 * into merchant, date, line items, grand total, confidence, and warnings.
 */
export function parseSlipText(rawText: string): ParsedSlipResult {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return {
      merchant: "Unknown Merchant",
      dateIso: null,
      totalMinor: null,
      items: [],
      rawText,
      confidence: "low",
      warnings: ["No text provided to parse."],
    };
  }

  const lines = normalized
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);

  const merchant = extractMerchant(lines);
  const dateIso = extractDateIso(normalized);
  const warnings: string[] = [];

  const items: Array<{ name: string; amountMinor: number }> = [];
  let detectedTotalMinor: number | null = null;

  for (const line of lines) {
    const money = extractLastMoneyInLine(line);
    if (!money) continue;

    if (TOTAL_LINE_REGEX.test(line) && !/subtotal|sub\s*total|ยอดย่อย/i.test(line)) {
      // Keep the latest total line (typically Grand Total / Net Total appears last)
      detectedTotalMinor = money.amountMinor;
      continue;
    }

    if (SUMMARY_OR_META_REGEX.test(line)) {
      continue;
    }

    // Skip date/timestamp metadata lines (e.g., "Date: 09/12/2569 19:45" or "9 ธ.ค. 69 12:18 น.")
    if (extractDateIso(line) !== null || /\b\d{1,2}:\d{2}\b/.test(line)) {
      continue;
    }

    const namePart = line
      .slice(0, line.lastIndexOf(money.rawToken))
      .replace(/[-–—.:•]+$/, "")
      .trim();

    if (namePart.length >= 2 && !PAYEE_LINE_REGEX.test(line)) {
      items.push({ name: namePart, amountMinor: money.amountMinor });
    }
  }

  const itemsSum = items.reduce((acc, item) => acc + item.amountMinor, 0);
  let totalMinor = detectedTotalMinor;

  if (totalMinor === null && itemsSum > 0) {
    totalMinor = itemsSum;
    warnings.push("Total line not found; inferred total from sum of items.");
  }

  if (merchant === "Unknown Merchant") {
    warnings.push("Could not confidently identify merchant name.");
  }
  if (dateIso === null) {
    warnings.push("No date detected in slip text.");
  }
  if (totalMinor === null) {
    warnings.push("Could not detect any monetary total.");
  }

  let confidence: ParsedSlipResult["confidence"] = "high";
  if (totalMinor === null) {
    confidence = "low";
  } else if (warnings.length > 0) {
    confidence = "medium";
  }

  return {
    merchant,
    dateIso,
    totalMinor,
    items,
    rawText,
    confidence,
    warnings,
  };
}
