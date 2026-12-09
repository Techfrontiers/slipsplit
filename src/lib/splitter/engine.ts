import type {
  BillInput,
  CurrencyCode,
  ParticipantShare,
  SettlementTransfer,
  SplitSummary,
} from "@/lib/types";

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  THB: "฿",
  USD: "$",
  INR: "₹",
  EUR: "€",
};

/**
 * Formats integer minor units (e.g., 12550 satang) into a human-readable currency string ("฿125.50").
 */
export function formatMinorAmount(
  amountMinor: number,
  currency: CurrencyCode = "THB",
): string {
  const symbol = CURRENCY_SYMBOLS[currency];
  const sign = amountMinor < 0 ? "-" : "";
  const abs = Math.abs(Math.round(amountMinor));
  const major = Math.floor(abs / 100);
  const minor = abs % 100;
  const formattedMajor = major.toLocaleString("en-US");
  const formattedMinor = String(minor).padStart(2, "0");
  return `${sign}${symbol}${formattedMajor}.${formattedMinor}`;
}

/**
 * Distributes an integer `totalMinor` across buckets proportionally to `weights`
 * using the Largest Remainder (Hamilton) method.
 *
 * Guarantees:
 * - Every output entry is an integer.
 * - `sum(output) === totalMinor` (zero rounding drift).
 * - Ties are broken deterministically by ascending index.
 */
export function allocateByWeights(
  totalMinor: number,
  weights: number[],
): number[] {
  const count = weights.length;
  if (count === 0) return [];
  if (totalMinor === 0) return new Array<number>(count).fill(0);

  const safeWeights = weights.map((w) => Math.max(0, Math.round(w)));
  const totalWeight = safeWeights.reduce((acc, w) => acc + w, 0);

  // If all weights are zero, fall back to equal distribution.
  const effectiveWeights =
    totalWeight > 0 ? safeWeights : new Array<number>(count).fill(1);
  const denominator = totalWeight > 0 ? totalWeight : count;

  const sign = totalMinor < 0 ? -1 : 1;
  const absTotal = Math.abs(Math.round(totalMinor));

  const items = effectiveWeights.map((weight, index) => {
    const numerator = absTotal * weight;
    const base = Math.floor(numerator / denominator);
    const remainder = numerator % denominator;
    return { index, base, remainder };
  });

  const allocatedBase = items.reduce((acc, item) => acc + item.base, 0);
  const leftover = absTotal - allocatedBase;

  const sortedByRemainder = [...items].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.index - b.index;
  });

  const result = items.map((item) => item.base);
  for (let i = 0; i < leftover; i++) {
    const target = sortedByRemainder[i % count];
    if (target) {
      result[target.index] += 1;
    }
  }

  return result.map((val) => (val === 0 ? 0 : val * sign));
}

/**
 * Simplifies net balances into a minimal list of settlement transfers
 * using greedy largest-debtor to largest-creditor matching.
 */
export function simplifyDebts(
  shares: ParticipantShare[],
): SettlementTransfer[] {
  const creditors = shares
    .filter((s) => s.netBalanceMinor > 0)
    .map((s) => ({
      id: s.participantId,
      name: s.name,
      remaining: s.netBalanceMinor,
    }))
    .sort((a, b) => b.remaining - a.remaining || a.id.localeCompare(b.id));

  const debtors = shares
    .filter((s) => s.netBalanceMinor < 0)
    .map((s) => ({
      id: s.participantId,
      name: s.name,
      remaining: -s.netBalanceMinor,
    }))
    .sort((a, b) => b.remaining - a.remaining || a.id.localeCompare(b.id));

  const transfers: SettlementTransfer[] = [];
  let cIdx = 0;
  let dIdx = 0;

  while (cIdx < creditors.length && dIdx < debtors.length) {
    const creditor = creditors[cIdx];
    const debtor = debtors[dIdx];
    if (!creditor || !debtor) break;

    const amount = Math.min(creditor.remaining, debtor.remaining);
    if (amount > 0) {
      transfers.push({
        fromParticipantId: debtor.id,
        fromName: debtor.name,
        toParticipantId: creditor.id,
        toName: creditor.name,
        amountMinor: amount,
      });
    }

    creditor.remaining -= amount;
    debtor.remaining -= amount;

    if (creditor.remaining === 0) cIdx += 1;
    if (debtor.remaining === 0) dIdx += 1;
  }

  return transfers;
}

/**
 * Calculates itemized/equal shares, compounded or non-compounded Service Charge & VAT,
 * exact per-participant totals, and minimal settlement transfers.
 */
export function calculateSplit(bill: BillInput): SplitSummary {
  if (bill.participants.length === 0) {
    return {
      subtotalMinor: 0,
      serviceChargeMinor: 0,
      vatMinor: 0,
      grandTotalMinor: 0,
      shares: [],
      transfers: [],
    };
  }

  const participantIds = bill.participants.map((p) => p.id);
  const participantIndex = new Map<string, number>();
  participantIds.forEach((id, idx) => participantIndex.set(id, idx));

  const subtotals = new Array<number>(bill.participants.length).fill(0);
  let subtotalMinor = 0;

  for (const item of bill.items) {
    const itemAmount = Math.round(item.amountMinor);
    subtotalMinor += itemAmount;

    const validAssigned = item.assignedTo.filter((id) =>
      participantIndex.has(id),
    );
    const recipients =
      validAssigned.length > 0 ? validAssigned : participantIds;

    const itemShares = allocateByWeights(
      itemAmount,
      new Array<number>(recipients.length).fill(1),
    );

    recipients.forEach((id, idx) => {
      const pIdx = participantIndex.get(id);
      if (pIdx !== undefined) {
        subtotals[pIdx] += itemShares[idx] ?? 0;
      }
    });
  }

  const scRate = Math.max(0, bill.tax.serviceChargePercent);
  const vatRate = Math.max(0, bill.tax.vatPercent);

  const serviceChargeMinor = Math.round((subtotalMinor * scRate) / 100);
  const vatBase = bill.tax.vatCompoundedOnServiceCharge
    ? subtotalMinor + serviceChargeMinor
    : subtotalMinor;
  const vatMinor = Math.round((vatBase * vatRate) / 100);
  const grandTotalMinor = subtotalMinor + serviceChargeMinor + vatMinor;

  const scAllocations = allocateByWeights(serviceChargeMinor, subtotals);
  const vatWeights = bill.tax.vatCompoundedOnServiceCharge
    ? subtotals.map((sub, idx) => sub + (scAllocations[idx] ?? 0))
    : subtotals;
  const vatAllocations = allocateByWeights(vatMinor, vatWeights);

  const paidByParticipant = new Map<string, number>();
  for (const payment of bill.payments) {
    if (!participantIndex.has(payment.participantId)) continue;
    const prev = paidByParticipant.get(payment.participantId) ?? 0;
    paidByParticipant.set(
      payment.participantId,
      prev + Math.round(payment.paidMinor),
    );
  }

  const shares: ParticipantShare[] = bill.participants.map((p, idx) => {
    const sub = subtotals[idx] ?? 0;
    const sc = scAllocations[idx] ?? 0;
    const vat = vatAllocations[idx] ?? 0;
    const totalOwed = sub + sc + vat;
    const totalPaid = paidByParticipant.get(p.id) ?? 0;

    return {
      participantId: p.id,
      name: p.name,
      subtotalMinor: sub,
      serviceChargeMinor: sc,
      vatMinor: vat,
      totalOwedMinor: totalOwed,
      totalPaidMinor: totalPaid,
      netBalanceMinor: totalPaid - totalOwed,
    };
  });

  const transfers = simplifyDebts(shares);

  return {
    subtotalMinor,
    serviceChargeMinor,
    vatMinor,
    grandTotalMinor,
    shares,
    transfers,
  };
}

/**
 * Formats a clean, chat-ready summary suitable for pasting into LINE, WhatsApp, or Messenger.
 */
export function formatChatSummary(
  bill: BillInput,
  summary: SplitSummary,
): string {
  const fmt = (minor: number) => formatMinorAmount(minor, bill.currency);
  const lines: string[] = [
    `🧾 ${bill.title} (${bill.dateIso})`,
    `Subtotal: ${fmt(summary.subtotalMinor)}`,
  ];

  if (summary.serviceChargeMinor > 0) {
    lines.push(
      `Service Charge (${bill.tax.serviceChargePercent}%): ${fmt(summary.serviceChargeMinor)}`,
    );
  }
  if (summary.vatMinor > 0) {
    lines.push(`VAT (${bill.tax.vatPercent}%): ${fmt(summary.vatMinor)}`);
  }

  lines.push(`Total: ${fmt(summary.grandTotalMinor)}`);
  lines.push("");
  lines.push("👥 Per Person:");
  for (const share of summary.shares) {
    lines.push(`- ${share.name}: ${fmt(share.totalOwedMinor)}`);
  }

  lines.push("");
  if (summary.transfers.length === 0) {
    lines.push("✅ All settled! No transfers needed.");
  } else {
    lines.push("💸 Transfers:");
    for (const t of summary.transfers) {
      lines.push(`- ${t.fromName} → ${t.toName}: ${fmt(t.amountMinor)}`);
    }
  }

  return lines.join("\n");
}
