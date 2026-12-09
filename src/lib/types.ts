/**
 * Canonical domain types for SlipSplit.
 * All monetary amounts are stored in integer minor units (satang/cents: 100 = 1.00 THB)
 * to eliminate floating-point rounding errors.
 */

export type CurrencyCode = "THB" | "USD" | "INR" | "EUR";

export type ExpenseCategory =
  | "food"
  | "transport"
  | "shopping"
  | "utilities"
  | "entertainment"
  | "health"
  | "other";

export interface Participant {
  id: string;
  name: string;
}

export interface BillLineItem {
  id: string;
  name: string;
  /** Unit price in integer minor units (e.g., 12500 = 125.00). */
  amountMinor: number;
  /** Participant IDs sharing this item equally. Empty array means split among all participants. */
  assignedTo: string[];
}

export interface PaymentContribution {
  participantId: string;
  /** Amount actually paid upfront in integer minor units. */
  paidMinor: number;
}

export interface TaxConfig {
  /** Service charge percentage (e.g., 10 for 10%). */
  serviceChargePercent: number;
  /** VAT percentage (e.g., 7 for 7%). */
  vatPercent: number;
  /** If true, VAT is applied on (subtotal + serviceCharge), matching standard Thai restaurant bills. */
  vatCompoundedOnServiceCharge: boolean;
}

export interface BillInput {
  id: string;
  title: string;
  dateIso: string;
  currency: CurrencyCode;
  participants: Participant[];
  items: BillLineItem[];
  payments: PaymentContribution[];
  tax: TaxConfig;
}

export interface ParticipantShare {
  participantId: string;
  name: string;
  subtotalMinor: number;
  serviceChargeMinor: number;
  vatMinor: number;
  totalOwedMinor: number;
  totalPaidMinor: number;
  /** Positive = should receive money; Negative = owes money. */
  netBalanceMinor: number;
}

export interface SettlementTransfer {
  fromParticipantId: string;
  fromName: string;
  toParticipantId: string;
  toName: string;
  amountMinor: number;
}

export interface SplitSummary {
  subtotalMinor: number;
  serviceChargeMinor: number;
  vatMinor: number;
  grandTotalMinor: number;
  shares: ParticipantShare[];
  transfers: SettlementTransfer[];
}

export interface ParsedSlipResult {
  merchant: string;
  dateIso: string | null;
  totalMinor: number | null;
  items: Array<{ name: string; amountMinor: number }>;
  rawText: string;
  confidence: "high" | "medium" | "low";
  warnings: string[];
}

export interface ExpenseRecord {
  id: string;
  merchant: string;
  dateIso: string;
  category: ExpenseCategory;
  amountMinor: number;
  currency: CurrencyCode;
  source: "manual" | "slip_ocr" | "split_bill";
  notes?: string;
}
