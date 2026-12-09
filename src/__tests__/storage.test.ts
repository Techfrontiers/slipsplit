import { describe, expect, it } from "vitest";
import {
  evaluateBudgetStatus,
  exportExpensesToCsv,
  exportExpensesToJson,
  SAMPLE_EXPENSES,
  summarizeByCategory,
} from "@/lib/storage/expenseStore";
import type { ExpenseRecord } from "@/lib/types";

describe("exportExpensesToCsv", () => {
  it("exports RFC-4180 CSV and escapes commas and quotes safely", () => {
    const records: ExpenseRecord[] = [
      {
        id: "e1",
        merchant: 'Roast, "Co." Cafe',
        dateIso: "2026-12-09",
        category: "food",
        amountMinor: 29050,
        currency: "THB",
        source: "slip_ocr",
        notes: "Coffee, pastry",
      },
    ];

    const csv = exportExpensesToCsv(records);
    const lines = csv.split("\n");
    expect(lines[0]).toBe(
      "id,date,merchant,category,amount,currency,source,notes",
    );
    expect(lines[1]).toBe(
      'e1,2026-12-09,"Roast, ""Co."" Cafe",food,290.50,THB,slip_ocr,"Coffee, pastry"',
    );
  });
});

describe("exportExpensesToJson", () => {
  it("serializes expenses as valid JSON matching the input records", () => {
    const json = exportExpensesToJson(SAMPLE_EXPENSES);
    const parsed = JSON.parse(json) as ExpenseRecord[];
    expect(parsed).toEqual(SAMPLE_EXPENSES);
  });
});

describe("summarizeByCategory", () => {
  it("groups expenses by category and sorts descending by total", () => {
    const summary = summarizeByCategory(SAMPLE_EXPENSES);
    expect(summary[0]?.category).toBe("food");
    expect(summary[0]?.count).toBe(2);
    expect(summary[0]?.totalMinor).toBe(59860);
    expect(summary[1]?.category).toBe("utilities");
    expect(summary[1]?.totalMinor).toBe(42000);
  });
});

describe("evaluateBudgetStatus", () => {
  it("detects safe, warning (>=80%), and exceeded (>100%) budget levels", () => {
    // Total of SAMPLE_EXPENSES = 35310 + 24550 + 12400 + 42000 = 114260 (1,142.60 THB)
    expect(evaluateBudgetStatus(SAMPLE_EXPENSES, 200000).level).toBe("safe");
    expect(evaluateBudgetStatus(SAMPLE_EXPENSES, 130000).level).toBe("warning");
    const exceeded = evaluateBudgetStatus(SAMPLE_EXPENSES, 100000);
    expect(exceeded.level).toBe("exceeded");
    expect(exceeded.remainingMinor).toBe(-14260);
  });
});
