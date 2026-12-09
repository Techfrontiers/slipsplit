import { describe, expect, it } from "vitest";
import {
  extractDateIso,
  parseMoneyToMinor,
  parseSlipText,
} from "@/lib/parser/slipParser";
import { SAMPLE_SLIPS } from "@/lib/parser/sampleSlips";

describe("parseMoneyToMinor", () => {
  it("parses Thai, English, and formatted currency strings into integer minor units", () => {
    expect(parseMoneyToMinor("฿1,250.00")).toBe(125000);
    expect(parseMoneyToMinor("245.50 บาท")).toBe(24550);
    expect(parseMoneyToMinor("THB 290.00")).toBe(29000);
    expect(parseMoneyToMinor("$89.5")).toBe(8950);
    expect(parseMoneyToMinor("450")).toBe(45000);
    expect(parseMoneyToMinor("-12.34")).toBe(-1234);
    expect(parseMoneyToMinor("not-a-number")).toBeNull();
  });
});

describe("extractDateIso", () => {
  it("extracts ISO, DD/MM/YYYY, Buddhist Era, Thai short month, and English dates", () => {
    expect(extractDateIso("Date: 2026-12-09")).toBe("2026-12-09");
    expect(extractDateIso("Date: 09/12/2026 19:45")).toBe("2026-12-09");
    expect(extractDateIso("Date: 09/12/2569 19:45")).toBe("2026-12-09");
    expect(extractDateIso("9 ธ.ค. 69 12:18 น.")).toBe("2026-12-09");
    expect(extractDateIso("09 ธ.ค. 2569")).toBe("2026-12-09");
    expect(extractDateIso("09 Dec 2026")).toBe("2026-12-09");
    expect(extractDateIso("No date here")).toBeNull();
  });
});

describe("parseSlipText", () => {
  it("parses the Thai Shabu restaurant receipt sample accurately", () => {
    const fixture = SAMPLE_SLIPS.find((s) => s.id === "thai-shabu-receipt")!;
    const parsed = parseSlipText(fixture.rawText);

    expect(parsed.merchant).toBe("Kuro Shabu Siam");
    expect(parsed.dateIso).toBe("2026-12-09");
    expect(parsed.totalMinor).toBe(117700);
    expect(parsed.items).toEqual([
      { name: "Wagyu Shabu Set", amountMinor: 60000 },
      { name: "Matcha Latte", amountMinor: 10000 },
      { name: "Mango Bingsu", amountMinor: 30000 },
    ]);
    expect(parsed.confidence).toBe("high");
    expect(parsed.warnings).toEqual([]);
  });

  it("parses the Thai PromptPay bank transfer slip sample accurately", () => {
    const fixture = SAMPLE_SLIPS.find((s) => s.id === "thai-bank-slip")!;
    const parsed = parseSlipText(fixture.rawText);

    expect(parsed.merchant).toBe("ร้านกาแฟอาราบิก้า สุขุมวิท");
    expect(parsed.dateIso).toBe("2026-12-09");
    expect(parsed.totalMinor).toBe(24550);
    expect(parsed.items).toEqual([]);
    expect(parsed.confidence).toBe("high");
  });

  it("parses the English cafe receipt sample accurately", () => {
    const fixture = SAMPLE_SLIPS.find((s) => s.id === "english-cafe-receipt")!;
    const parsed = parseSlipText(fixture.rawText);

    expect(parsed.merchant).toBe("Roast & Co. Coffee");
    expect(parsed.dateIso).toBe("2026-12-09");
    expect(parsed.totalMinor).toBe(29000);
    expect(parsed.items).toHaveLength(3);
    expect(parsed.confidence).toBe("high");
  });

  it("infers total from line items with a warning when no Total line exists", () => {
    const parsed = parseSlipText(
      ["Street Noodle Stall", "Boat Noodles 65.00", "Thai Iced Tea 35.00"].join(
        "\n",
      ),
    );

    expect(parsed.merchant).toBe("Street Noodle Stall");
    expect(parsed.totalMinor).toBe(10000);
    expect(parsed.confidence).toBe("medium");
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it("returns low confidence and warnings on empty or unparseable text", () => {
    const empty = parseSlipText("   ");
    expect(empty.totalMinor).toBeNull();
    expect(empty.confidence).toBe("low");

    const gibberish = parseSlipText("hello world without numbers");
    expect(gibberish.totalMinor).toBeNull();
    expect(gibberish.confidence).toBe("low");
  });
});
