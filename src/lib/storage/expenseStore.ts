import type { CurrencyCode, ExpenseCategory, ExpenseRecord } from "@/lib/types";

export const EXPENSES_STORAGE_KEY = "slipsplit.expenses.v1";
export const BUDGET_STORAGE_KEY = "slipsplit.monthlyBudgetMinor.v1";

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
    merchant: "ร้านกาแฟอาราบิก้า สุขุมวิท",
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
