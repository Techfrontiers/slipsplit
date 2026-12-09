import { describe, expect, it } from "vitest";
import {
  allocateByWeights,
  calculateSplit,
  formatChatSummary,
  formatMinorAmount,
  simplifyDebts,
} from "@/lib/splitter/engine";
import type { BillInput, ParticipantShare } from "@/lib/types";

describe("formatMinorAmount", () => {
  it("formats THB, USD, INR, and EUR with exact two decimals", () => {
    expect(formatMinorAmount(125000, "THB")).toBe("฿1,250.00");
    expect(formatMinorAmount(3334, "THB")).toBe("฿33.34");
    expect(formatMinorAmount(99, "USD")).toBe("$0.99");
    expect(formatMinorAmount(-505, "INR")).toBe("-₹5.05");
    expect(formatMinorAmount(0, "EUR")).toBe("€0.00");
  });
});

describe("allocateByWeights", () => {
  it("distributes indivisible totals without losing a single satang", () => {
    const shares = allocateByWeights(10000, [1, 1, 1]);
    expect(shares).toEqual([3334, 3333, 3333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10000);
  });

  it("allocates proportionally using largest remainder", () => {
    const shares = allocateByWeights(100, [1, 2, 3]);
    // Exact: 16.666..., 33.333..., 50.0 -> floors: 16, 33, 50 (sum 99)
    // Remainders: 4/6, 2/6, 0/6 -> index 0 gets +1 => [17, 33, 50]
    expect(shares).toEqual([17, 33, 50]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("handles zero total and empty weights gracefully", () => {
    expect(allocateByWeights(0, [1, 2, 3])).toEqual([0, 0, 0]);
    expect(allocateByWeights(500, [])).toEqual([]);
  });

  it("falls back to equal split when all weights are zero", () => {
    expect(allocateByWeights(100, [0, 0, 0])).toEqual([34, 33, 33]);
  });
});

describe("calculateSplit", () => {
  it("splits a Thai restaurant bill with compounded 10% SC + 7% VAT accurately", () => {
    const bill: BillInput = {
      id: "bill-thai-1",
      title: "Shabu Dinner",
      dateIso: "2026-12-09",
      currency: "THB",
      participants: [
        { id: "alice", name: "Alice" },
        { id: "bob", name: "Bob" },
        { id: "carol", name: "Carol" },
      ],
      items: [
        // Shared pot: 600.00 -> 200.00 each
        { id: "i1", name: "Shabu Set", amountMinor: 60000, assignedTo: [] },
        // Alice's drink: 100.00
        { id: "i2", name: "Matcha", amountMinor: 10000, assignedTo: ["alice"] },
        // Bob & Carol shared dessert: 300.00 -> 150.00 each
        {
          id: "i3",
          name: "Bingsu",
          amountMinor: 30000,
          assignedTo: ["bob", "carol"],
        },
      ],
      payments: [{ participantId: "alice", paidMinor: 117700 }],
      tax: {
        serviceChargePercent: 10,
        vatPercent: 7,
        vatCompoundedOnServiceCharge: true,
      },
    };

    const result = calculateSplit(bill);

    // Subtotal = 1,000.00 (100000)
    // SC 10% = 100.00 (10000)
    // VAT 7% on 1,100.00 = 77.00 (7700)
    // Grand Total = 1,177.00 (117700)
    expect(result.subtotalMinor).toBe(100000);
    expect(result.serviceChargeMinor).toBe(10000);
    expect(result.vatMinor).toBe(7700);
    expect(result.grandTotalMinor).toBe(117700);

    // Alice subtotal = 300.00 (30%), Bob = 350.00 (35%), Carol = 350.00 (35%)
    const alice = result.shares.find((s) => s.participantId === "alice")!;
    const bob = result.shares.find((s) => s.participantId === "bob")!;
    const carol = result.shares.find((s) => s.participantId === "carol")!;

    expect(alice.subtotalMinor).toBe(30000);
    expect(bob.subtotalMinor).toBe(35000);
    expect(carol.subtotalMinor).toBe(35000);

    // Exact sum invariants
    expect(
      result.shares.reduce((sum, s) => sum + s.totalOwedMinor, 0),
    ).toBe(result.grandTotalMinor);

    // Alice paid everything -> Bob and Carol each owe Alice 411.95 (41195)
    expect(bob.totalOwedMinor).toBe(41195);
    expect(carol.totalOwedMinor).toBe(41195);
    expect(alice.totalOwedMinor).toBe(35310);

    expect(result.transfers).toEqual([
      {
        fromParticipantId: "bob",
        fromName: "Bob",
        toParticipantId: "alice",
        toName: "Alice",
        amountMinor: 41195,
      },
      {
        fromParticipantId: "carol",
        fromName: "Carol",
        toParticipantId: "alice",
        toName: "Alice",
        amountMinor: 41195,
      },
    ]);
  });

  it("supports non-compounded tax (SC and VAT both on subtotal)", () => {
    const bill: BillInput = {
      id: "bill-non-comp",
      title: "Cafe",
      dateIso: "2026-12-09",
      currency: "THB",
      participants: [
        { id: "p1", name: "A" },
        { id: "p2", name: "B" },
      ],
      items: [{ id: "i1", name: "Coffee", amountMinor: 10000, assignedTo: [] }],
      payments: [{ participantId: "p1", paidMinor: 11700 }],
      tax: {
        serviceChargePercent: 10,
        vatPercent: 7,
        vatCompoundedOnServiceCharge: false,
      },
    };

    const result = calculateSplit(bill);
    expect(result.serviceChargeMinor).toBe(1000);
    expect(result.vatMinor).toBe(700);
    expect(result.grandTotalMinor).toBe(11700);
  });

  it("minimizes transfers when multiple people pay upfront", () => {
    const bill: BillInput = {
      id: "bill-multi-payer",
      title: "Weekend Trip",
      dateIso: "2026-12-09",
      currency: "THB",
      participants: [
        { id: "a", name: "Alice" },
        { id: "b", name: "Bob" },
        { id: "c", name: "Carol" },
      ],
      items: [
        { id: "i1", name: "Dinner", amountMinor: 90000, assignedTo: [] },
        { id: "i2", name: "Taxi", amountMinor: 30000, assignedTo: [] },
      ],
      // Total = 1200.00 -> 400.00 each
      // Alice paid 900 (+500), Bob paid 300 (-100), Carol paid 0 (-400)
      payments: [
        { participantId: "a", paidMinor: 90000 },
        { participantId: "b", paidMinor: 30000 },
      ],
      tax: {
        serviceChargePercent: 0,
        vatPercent: 0,
        vatCompoundedOnServiceCharge: false,
      },
    };

    const result = calculateSplit(bill);
    expect(result.transfers).toEqual([
      {
        fromParticipantId: "c",
        fromName: "Carol",
        toParticipantId: "a",
        toName: "Alice",
        amountMinor: 40000,
      },
      {
        fromParticipantId: "b",
        fromName: "Bob",
        toParticipantId: "a",
        toName: "Alice",
        amountMinor: 10000,
      },
    ]);
  });

  it("handles a participant who ordered nothing but paid for everyone", () => {
    const bill: BillInput = {
      id: "bill-host",
      title: "Host Paid",
      dateIso: "2026-12-09",
      currency: "THB",
      participants: [
        { id: "host", name: "Host" },
        { id: "guest", name: "Guest" },
      ],
      items: [
        { id: "i1", name: "Steak", amountMinor: 50000, assignedTo: ["guest"] },
      ],
      payments: [{ participantId: "host", paidMinor: 50000 }],
      tax: {
        serviceChargePercent: 0,
        vatPercent: 0,
        vatCompoundedOnServiceCharge: true,
      },
    };

    const result = calculateSplit(bill);
    expect(result.transfers).toHaveLength(1);
    expect(result.transfers[0]).toMatchObject({
      fromName: "Guest",
      toName: "Host",
      amountMinor: 50000,
    });
  });

  it("handles empty participants without crashing", () => {
    const result = calculateSplit({
      id: "empty",
      title: "Empty",
      dateIso: "2026-12-09",
      currency: "THB",
      participants: [],
      items: [],
      payments: [],
      tax: {
        serviceChargePercent: 10,
        vatPercent: 7,
        vatCompoundedOnServiceCharge: true,
      },
    });
    expect(result.grandTotalMinor).toBe(0);
    expect(result.shares).toEqual([]);
    expect(result.transfers).toEqual([]);
  });
});

describe("simplifyDebts", () => {
  it("produces at most N-1 transfers for N participants", () => {
    const shares: ParticipantShare[] = [
      {
        participantId: "p1",
        name: "P1",
        subtotalMinor: 0,
        serviceChargeMinor: 0,
        vatMinor: 0,
        totalOwedMinor: 0,
        totalPaidMinor: 0,
        netBalanceMinor: 60000,
      },
      {
        participantId: "p2",
        name: "P2",
        subtotalMinor: 0,
        serviceChargeMinor: 0,
        vatMinor: 0,
        totalOwedMinor: 0,
        totalPaidMinor: 0,
        netBalanceMinor: 20000,
      },
      {
        participantId: "p3",
        name: "P3",
        subtotalMinor: 0,
        serviceChargeMinor: 0,
        vatMinor: 0,
        totalOwedMinor: 0,
        totalPaidMinor: 0,
        netBalanceMinor: -50000,
      },
      {
        participantId: "p4",
        name: "P4",
        subtotalMinor: 0,
        serviceChargeMinor: 0,
        vatMinor: 0,
        totalOwedMinor: 0,
        totalPaidMinor: 0,
        netBalanceMinor: -30000,
      },
    ];

    const transfers = simplifyDebts(shares);
    expect(transfers.length).toBeLessThanOrEqual(3);
    const totalMoved = transfers.reduce((sum, t) => sum + t.amountMinor, 0);
    expect(totalMoved).toBe(80000);
  });
});

describe("formatChatSummary", () => {
  it("generates a readable summary with transfers for chat apps", () => {
    const bill: BillInput = {
      id: "chat-1",
      title: "Friday Ramen",
      dateIso: "2026-12-09",
      currency: "THB",
      participants: [
        { id: "a", name: "Mint" },
        { id: "b", name: "Beam" },
      ],
      items: [{ id: "i1", name: "Ramen", amountMinor: 40000, assignedTo: [] }],
      payments: [{ participantId: "a", paidMinor: 40000 }],
      tax: {
        serviceChargePercent: 0,
        vatPercent: 0,
        vatCompoundedOnServiceCharge: true,
      },
    };

    const summary = calculateSplit(bill);
    const text = formatChatSummary(bill, summary);
    expect(text).toContain("Friday Ramen (2026-12-09)");
    expect(text).toContain("Total: ฿400.00");
    expect(text).toContain("Beam → Mint: ฿200.00");
  });
});
