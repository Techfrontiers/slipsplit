import type { BillInput, CurrencyCode, ExpenseCategory, ExpenseRecord } from "@/lib/types";

export const EXPENSES_STORAGE_KEY = "slipsplit.expenses.v1";
export const BUDGET_STORAGE_KEY = "slipsplit.monthlyBudgetMinor.v1";
export const BILLS_STORAGE_KEY = "slipsplit.bills.v1";

export interface SavedBill extends BillInput {
  /** Keys of settled transfers in format `${fromParticipantId}->${toParticipantId}` */
  settledTransferKeys?: string[];
  updatedAtIso: string;
}

export const SAMPLE_BILLS: SavedBill[] = [
  {
    id: "bill-shabu",
    title: "Kuro Shabu Siam",
    dateIso: "2026-12-09",
    currency: "THB",
    participants: [
      { id: "p-alice", name: "Alice" },
      { id: "p-bob", name: "Bob" },
      { id: "p-carol", name: "Carol" },
    ],
    items: [
      { id: "item-1", name: "Wagyu Shabu Set", amountMinor: 60000, assignedTo: [] },
      { id: "item-2", name: "Matcha Latte", amountMinor: 10000, assignedTo: ["p-alice"] },
      { id: "item-3", name: "Mango Bingsu", amountMinor: 30000, assignedTo: ["p-bob", "p-carol"] },
    ],
    payments: [{ participantId: "p-alice", paidMinor: 117700 }],
    tax: {
      serviceChargePercent: 10,
      vatPercent: 7,
      vatCompoundedOnServiceCharge: true,
    },
    settledTransferKeys: [],
    updatedAtIso: "2026-12-09T19:45:00Z",
  },
  {
    id: "bill-cafe",
    title: "Roast & Co. Coffee",
    dateIso: "2026-12-08",
    currency: "THB",
    participants: [
      { id: "p-alice", name: "Alice" },
      { id: "p-dan", name: "Dan" },
    ],
    items: [
      { id: "c-1", name: "Iced Americano", amountMinor: 9500, assignedTo: ["p-alice"] },
      { id: "c-2", name: "Butter Croissant", amountMinor: 8500, assignedTo: [] },
      { id: "c-3", name: "Yuzu Soda", amountMinor: 11000, assignedTo: ["p-dan"] },
    ],
    payments: [{ participantId: "p-dan", paidMinor: 29000 }],
    tax: {
      serviceChargePercent: 0,
      vatPercent: 0,
      vatCompoundedOnServiceCharge: false,
    },
    settledTransferKeys: ["p-alice->p-dan"],
    updatedAtIso: "2026-12-08T14:20:00Z",
  },
];

export function saveBillsToStorage(bills: SavedBill[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BILLS_STORAGE_KEY, JSON.stringify(bills));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export const EXPENSE_CATEGORIES: Array<{
  value: ExpenseCategory;
  label: string;
}> = [
  { value: "food", label: "Food & Drinks" },
  { value: "transport", label: "Transport" },
  { value: "shopping", label: "Shopping" },
  { value: "utilities", label: "Utilities" },
  { value: "entertainment", label: "Entertainment" },
  { value: "health", label: "Health" },
  { value: "other", label: "Other" },
];

export const SAMPLE_EXPENSES: ExpenseRecord[] = [
  {
    id: "exp-demo-1",
    merchant: "Kuro Shabu Siam",
    dateIso: "2026-12-09",
    category: "food",
    amountMinor: 35310,
    currency: "THB",
    source: "split_bill",
    notes: "My share from Shabu Dinner",
  },
  {
    id: "exp-demo-2",
    merchant: "Arabica Coffee Roasters",
    dateIso: "2026-12-09",
    category: "food",
    amountMinor: 24550,
    currency: "THB",
    source: "slip_ocr",
    notes: "PromptPay transfer slip",
  },
  {
    id: "exp-demo-3",
    merchant: "BTS Skytrain",
    dateIso: "2026-12-08",
    category: "transport",
    amountMinor: 12400,
    currency: "THB",
    source: "manual",
    notes: "Round trip to Siam",
  },
  {
    id: "exp-demo-4",
    merchant: "Cloud & Domain Renewal",
    dateIso: "2026-12-05",
    category: "utilities",
    amountMinor: 42000,
    currency: "THB",
    source: "manual",
  },
];

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Exports expense records to RFC-4180 compliant CSV with major-unit decimal amounts.
 */
export function exportExpensesToCsv(expenses: ExpenseRecord[]): string {
  const header = [
    "id",
    "date",
    "merchant",
    "category",
    "amount",
    "currency",
    "source",
    "notes",
  ];

  const rows = expenses.map((e) => [
    e.id,
    e.dateIso,
    e.merchant,
    e.category,
    (e.amountMinor / 100).toFixed(2),
    e.currency,
    e.source,
    e.notes ?? "",
  ]);

  return [header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\n");
}

export function exportExpensesToJson(expenses: ExpenseRecord[]): string {
  return JSON.stringify(expenses, null, 2);
}

export interface CategoryTotal {
  category: ExpenseCategory;
  totalMinor: number;
  count: number;
  percentage: number;
}

export function summarizeByCategory(
  expenses: ExpenseRecord[],
): CategoryTotal[] {
  const grandTotal = expenses.reduce((sum, e) => sum + e.amountMinor, 0);
  const grouped = new Map<ExpenseCategory, { totalMinor: number; count: number }>();

  for (const e of expenses) {
    const prev = grouped.get(e.category) ?? { totalMinor: 0, count: 0 };
    grouped.set(e.category, {
      totalMinor: prev.totalMinor + e.amountMinor,
      count: prev.count + 1,
    });
  }

  return [...grouped.entries()]
    .map(([category, stats]) => ({
      category,
      totalMinor: stats.totalMinor,
      count: stats.count,
      percentage:
        grandTotal > 0 ? Math.round((stats.totalMinor / grandTotal) * 100) : 0,
    }))
    .sort((a, b) => b.totalMinor - a.totalMinor);
}

export interface BudgetStatus {
  spentMinor: number;
  budgetMinor: number;
  remainingMinor: number;
  percentUsed: number;
  level: "safe" | "warning" | "exceeded";
}

export function evaluateBudgetStatus(
  expenses: ExpenseRecord[],
  budgetMinor: number,
  currencyFilter?: CurrencyCode,
): BudgetStatus {
  const filtered = currencyFilter
    ? expenses.filter((e) => e.currency === currencyFilter)
    : expenses;
  const spentMinor = filtered.reduce((sum, e) => sum + e.amountMinor, 0);
  const safeBudget = Math.max(0, Math.round(budgetMinor));
  const remainingMinor = safeBudget - spentMinor;
  const percentUsed =
    safeBudget > 0 ? Math.round((spentMinor / safeBudget) * 100) : 0;

  let level: BudgetStatus["level"] = "safe";
  if (safeBudget > 0 && spentMinor > safeBudget) {
    level = "exceeded";
  } else if (safeBudget > 0 && percentUsed >= 80) {
    level = "warning";
  }

  return {
    spentMinor,
    budgetMinor: safeBudget,
    remainingMinor,
    percentUsed,
    level,
  };
}

export function loadExpensesFromStorage(): ExpenseRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(EXPENSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ExpenseRecord =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as ExpenseRecord).id === "string" &&
        typeof (item as ExpenseRecord).merchant === "string" &&
        typeof (item as ExpenseRecord).amountMinor === "number",
    );
  } catch {
    return [];
  }
}

export function saveExpensesToStorage(expenses: ExpenseRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EXPENSES_STORAGE_KEY, JSON.stringify(expenses));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadBudgetFromStorage(defaultMinor = 1000000): number {
  if (typeof window === "undefined") return defaultMinor;
  try {
    const raw = window.localStorage.getItem(BUDGET_STORAGE_KEY);
    if (!raw) return defaultMinor;
    const num = Number.parseInt(raw, 10);
    return Number.isFinite(num) && num >= 0 ? num : defaultMinor;
  } catch {
    return defaultMinor;
  }
}

export function saveBudgetToStorage(budgetMinor: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      BUDGET_STORAGE_KEY,
      String(Math.max(0, Math.round(budgetMinor))),
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}
