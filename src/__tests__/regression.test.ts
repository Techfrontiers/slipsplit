import { describe, expect, it } from "vitest";
import { allocateByWeights, calculateSplit } from "@/lib/splitter/engine";
import { parseSlipText } from "@/lib/parser/slipParser";
import { exportExpensesToCsv } from "@/lib/storage/expenseStore";
import type { BillInput, ExpenseRecord } from "@/lib/types";

describe("Stage 5: Satang-exact invariant stress tests", () => {
  it("preserves exact sum invariant across 50 varied totals and group sizes", () => {
    for (let total = 1; total <= 50; total++) {
      const amountMinor = total * 137; // prime-ish satang totals
      for (const groupSize of [2, 3, 5, 7, 11]) {
        const weights = Array.from({ length: groupSize }, (_, i) => i + 1);
        const allocated = allocateByWeights(amountMinor, weights);
        expect(allocated).toHaveLength(groupSize);
        expect(allocated.reduce((a, b) => a + b, 0)).toBe(amountMinor);
        expect(allocated.every((n) => Number.isInteger(n))).toBe(true);
      }
    }
  });

  it("ensures sum of participant totalOwed always equals grandTotal for 8-person mixed bill", () => {
    const participants = Array.from({ length: 8 }, (_, i) => ({
      id: `p${i + 1}`,
      name: `Friend ${i + 1}`,
    }));

    const bill: BillInput = {
      id: "stress-8",
      title: "Birthday Izakaya",
      dateIso: "2026-12-10",
      currency: "THB",
      participants,
      items: [
        { id: "i1", name: "Sashimi Platter", amountMinor: 149900, assignedTo: [] },
        { id: "i2", name: "Craft Beer", amountMinor: 53300, assignedTo: ["p1", "p3", "p5"] },
        { id: "i3", name: "Matcha Ice Cream", amountMinor: 27700, assignedTo: ["p2", "p4", "p6", "p7"] },
        { id: "i4", name: "Wagyu Skewers", amountMinor: 89100, assignedTo: ["p1", "p8"] },
      ],
      payments: [
        { participantId: "p1", paidMinor: 200000 },
        { participantId: "p4", paidMinor: 176640 },
      ],
      tax: {
        serviceChargePercent: 10,
        vatPercent: 7,
        vatCompoundedOnServiceCharge: true,
      },
    };

    const summary = calculateSplit(bill);
    const sumSubtotals = summary.shares.reduce((s, x) => s + x.subtotalMinor, 0);
    const sumSc = summary.shares.reduce((s, x) => s + x.serviceChargeMinor, 0);
    const sumVat = summary.shares.reduce((s, x) => s + x.vatMinor, 0);
    const sumOwed = summary.shares.reduce((s, x) => s + x.totalOwedMinor, 0);

    expect(sumSubtotals).toBe(summary.subtotalMinor);
    expect(sumSc).toBe(summary.serviceChargeMinor);
    expect(sumVat).toBe(summary.vatMinor);
    expect(sumOwed).toBe(summary.grandTotalMinor);
    expect(summary.transfers.length).toBeLessThanOrEqual(participants.length - 1);
  });

  it("falls back to all participants if an item references a deleted participant ID", () => {
    const bill: BillInput = {
      id: "orphan-assignee",
      title: "Orphan Test",
      dateIso: "2026-12-10",
      currency: "THB",
      participants: [
        { id: "p1", name: "A" },
        { id: "p2", name: "B" },
      ],
      items: [
        { id: "i1", name: "Cake", amountMinor: 20000, assignedTo: ["deleted-id"] },
      ],
      payments: [{ participantId: "p1", paidMinor: 20000 }],
      tax: {
        serviceChargePercent: 0,
        vatPercent: 0,
        vatCompoundedOnServiceCharge: false,
      },
    };

    const summary = calculateSplit(bill);
    expect(summary.shares[0]?.totalOwedMinor).toBe(10000);
    expect(summary.shares[1]?.totalOwedMinor).toBe(10000);
  });
});

describe("Stage 6: Regression tests for real parser bugs", () => {
  it("never parses timestamps (HH:MM) as line item prices", () => {
    const text = [
      "Somtum Der",
      "Date: 10/12/2569 20:45",
      "Papaya Salad 120.00",
      "Total 120.00",
    ].join("\n");

    const parsed = parseSlipText(text);
    expect(parsed.items).toEqual([{ name: "Papaya Salad", amountMinor: 12000 }]);
    expect(parsed.dateIso).toBe("2026-12-10");
  });

  it("never misreads 'Total' as a 'To' payee header", () => {
    const text = ["Baan Ice", "10 Dec 2026", "Yellow Curry 220.00", "Total 220.00"].join("\n");
    const parsed = parseSlipText(text);
    expect(parsed.merchant).toBe("Baan Ice");
    expect(parsed.totalMinor).toBe(22000);
  });

  it("never skips merchant names containing 'fee' (e.g. Coffee, Toffee)", () => {
    const text = ["Toffee Coffee Roasters", "10/12/2026", "Latte 110.00", "Total 110.00"].join("\n");
    const parsed = parseSlipText(text);
    expect(parsed.merchant).toBe("Toffee Coffee Roasters");
  });

  it("handles multiline notes safely in RFC-4180 CSV export", () => {
    const records: ExpenseRecord[] = [
      {
        id: "csv-ml",
        merchant: "Line\nBreak Cafe",
        dateIso: "2026-12-10",
        category: "food",
        amountMinor: 15000,
        currency: "THB",
        source: "manual",
        notes: 'Note with "quotes" and\nnewline',
      },
    ];
    const csv = exportExpensesToCsv(records);
    expect(csv).toContain('"Line\nBreak Cafe"');
    expect(csv).toContain('"Note with ""quotes"" and\nnewline"');
  });
});
