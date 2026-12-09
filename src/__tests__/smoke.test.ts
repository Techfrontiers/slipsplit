import { describe, expect, it } from "vitest";
import type { BillInput } from "@/lib/types";

describe("SlipSplit project scaffold", () => {
  it("supports integer minor-unit domain types", () => {
    const sample: BillInput = {
      id: "bill-001",
      title: "Team Lunch",
      dateIso: "2026-12-09",
      currency: "THB",
      participants: [
        { id: "p1", name: "Mint" },
        { id: "p2", name: "Beam" },
      ],
      items: [
        { id: "i1", name: "Pad Thai", amountMinor: 12000, assignedTo: ["p1"] },
        { id: "i2", name: "Tom Yum", amountMinor: 25000, assignedTo: [] },
      ],
      payments: [{ participantId: "p1", paidMinor: 37000 }],
      tax: {
        serviceChargePercent: 10,
        vatPercent: 7,
        vatCompoundedOnServiceCharge: true,
      },
    };

    expect(sample.items).toHaveLength(2);
    expect(sample.payments[0]?.paidMinor).toBe(37000);
  });
});
