"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Calculator,
  Check,
  Copy,
  Download,
  FileText,
  PieChart,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import {
  calculateSplit,
  formatChatSummary,
  formatMinorAmount,
} from "@/lib/splitter/engine";
import { parseMoneyToMinor, parseSlipText } from "@/lib/parser/slipParser";
import { SAMPLE_SLIPS } from "@/lib/parser/sampleSlips";
import { extractTextFromImage } from "@/lib/parser/ocrClient";
import {
  BUDGET_STORAGE_KEY,
  evaluateBudgetStatus,
  EXPENSE_CATEGORIES,
  EXPENSES_STORAGE_KEY,
  exportExpensesToCsv,
  exportExpensesToJson,
  SAMPLE_EXPENSES,
  saveBudgetToStorage,
  saveExpensesToStorage,
  summarizeByCategory,
} from "@/lib/storage/expenseStore";
import type {
  BillInput,
  BillLineItem,
  CurrencyCode,
  ExpenseCategory,
  ExpenseRecord,
  Participant,
  PaymentContribution,
} from "@/lib/types";

type ActiveTab = "splitter" | "tracker";

const INITIAL_BILL: BillInput = {
  id: "bill-initial",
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
    {
      id: "item-2",
      name: "Matcha Latte",
      amountMinor: 10000,
      assignedTo: ["p-alice"],
    },
    {
      id: "item-3",
      name: "Mango Bingsu",
      amountMinor: 30000,
      assignedTo: ["p-bob", "p-carol"],
    },
  ],
  payments: [{ participantId: "p-alice", paidMinor: 117700 }],
  tax: {
    serviceChargePercent: 10,
    vatPercent: 7,
    vatCompoundedOnServiceCharge: true,
  },
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const STORAGE_EVENT = "slipsplit-storage-update";

function subscribeToStorage(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(STORAGE_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(STORAGE_EVENT, handler);
  };
}

function getRawExpensesSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(EXPENSES_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getRawBudgetSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(BUDGET_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getServerNullSnapshot(): string | null {
  return null;
}

export default function SlipSplitWorkspace() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("splitter");

  // --- Slip Intake / OCR State ---
  const [rawSlipText, setRawSlipText] = useState<string>(
    SAMPLE_SLIPS[0]?.rawText ?? "",
  );
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [ocrError, setOcrError] = useState<string | null>(null);

  // --- Bill Splitter State ---
  const [bill, setBill] = useState<BillInput>(INITIAL_BILL);
  const [newParticipantName, setNewParticipantName] = useState("");
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // --- Expense Tracker State (synced via React 19 useSyncExternalStore) ---
  const rawExpensesJson = useSyncExternalStore(
    subscribeToStorage,
    getRawExpensesSnapshot,
    getServerNullSnapshot,
  );
  const rawBudgetStr = useSyncExternalStore(
    subscribeToStorage,
    getRawBudgetSnapshot,
    getServerNullSnapshot,
  );

  const expenses = useMemo<ExpenseRecord[]>(() => {
    if (!rawExpensesJson) return SAMPLE_EXPENSES;
    try {
      const parsed: unknown = JSON.parse(rawExpensesJson);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is ExpenseRecord =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as ExpenseRecord).id === "string" &&
            typeof (item as ExpenseRecord).merchant === "string" &&
            typeof (item as ExpenseRecord).amountMinor === "number",
        );
      }
    } catch {
      // fall through
    }
    return SAMPLE_EXPENSES;
  }, [rawExpensesJson]);

  const monthlyBudgetMinor = useMemo(() => {
    if (!rawBudgetStr) return 500000;
    const num = Number.parseInt(rawBudgetStr, 10);
    return Number.isFinite(num) && num >= 0 ? num : 500000;
  }, [rawBudgetStr]);

  function setExpenses(updater: (prev: ExpenseRecord[]) => ExpenseRecord[]) {
    const next = updater(expenses);
    saveExpensesToStorage(next);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(STORAGE_EVENT));
    }
  }

  function setMonthlyBudgetMinor(nextMinor: number) {
    saveBudgetToStorage(nextMinor);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(STORAGE_EVENT));
    }
  }

  const [manualMerchant, setManualMerchant] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualCategory, setManualCategory] = useState<ExpenseCategory>("food");
  const [manualDate, setManualDate] = useState("2026-12-09");
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | "all">(
    "all",
  );

  const parsedSlip = useMemo(() => parseSlipText(rawSlipText), [rawSlipText]);
  const splitSummary = useMemo(() => calculateSplit(bill), [bill]);
  const chatSummary = useMemo(
    () => formatChatSummary(bill, splitSummary),
    [bill, splitSummary],
  );

  const budgetStatus = useMemo(
    () => evaluateBudgetStatus(expenses, monthlyBudgetMinor),
    [expenses, monthlyBudgetMinor],
  );
  const categoryTotals = useMemo(
    () => summarizeByCategory(expenses),
    [expenses],
  );
  const filteredExpenses = useMemo(
    () =>
      categoryFilter === "all"
        ? expenses
        : expenses.filter((e) => e.category === categoryFilter),
    [expenses, categoryFilter],
  );

  function showToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  }

  // --- OCR Upload Handler ---
  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrError(null);
    setOcrStatus("Initializing OCR engine...");
    setOcrProgress(5);
    try {
      const text = await extractTextFromImage(file, {
        language: "eng+tha",
        onProgress: (update) => {
          setOcrStatus(update.status);
          setOcrProgress(update.progress);
        },
      });
      setRawSlipText(text);
      setOcrStatus(null);
      setOcrProgress(0);
      showToast("Scanned slip text successfully!");
    } catch (err) {
      setOcrError(
        err instanceof Error ? err.message : "Failed to run client-side OCR.",
      );
      setOcrStatus(null);
      setOcrProgress(0);
    } finally {
      e.target.value = "";
    }
  }

  // --- Load Parsed Slip into Bill Splitter ---
  function applyParsedSlipToBill() {
    const nextItems: BillLineItem[] =
      parsedSlip.items.length > 0
        ? parsedSlip.items.map((item) => ({
            id: makeId("item"),
            name: item.name,
            amountMinor: item.amountMinor,
            assignedTo: [],
          }))
        : parsedSlip.totalMinor
          ? [
              {
                id: makeId("item"),
                name: parsedSlip.merchant,
                amountMinor: parsedSlip.totalMinor,
                assignedTo: [],
              },
            ]
          : [];

    const hasServiceCharge = /service\s*charge|ค่าบริการ/i.test(rawSlipText);
    const hasVat = /\bvat\b|ภาษี/i.test(rawSlipText);
    const firstPayerId = bill.participants[0]?.id;

    const nextPayments: PaymentContribution[] =
      firstPayerId && parsedSlip.totalMinor
        ? [{ participantId: firstPayerId, paidMinor: parsedSlip.totalMinor }]
        : bill.payments;

    setBill((prev) => ({
      ...prev,
      title: parsedSlip.merchant,
      dateIso: parsedSlip.dateIso ?? prev.dateIso,
      items: nextItems.length > 0 ? nextItems : prev.items,
      payments: nextPayments,
      tax: {
        serviceChargePercent: hasServiceCharge ? 10 : 0,
        vatPercent: hasVat ? 7 : 0,
        vatCompoundedOnServiceCharge: true,
      },
    }));
    showToast(`Loaded "${parsedSlip.merchant}" into Bill Splitter`);
  }

  // --- Save Parsed Slip Directly to Personal Expenses ---
  function saveParsedSlipToExpenses() {
    if (!parsedSlip.totalMinor) return;
    const record: ExpenseRecord = {
      id: makeId("exp"),
      merchant: parsedSlip.merchant,
      dateIso: parsedSlip.dateIso ?? "2026-12-09",
      category: "food",
      amountMinor: parsedSlip.totalMinor,
      currency: bill.currency,
      source: "slip_ocr",
      notes: "Imported from Slip Intake",
    };
    setExpenses((prev) => [record, ...prev]);
    showToast(
      `Saved ${formatMinorAmount(record.amountMinor, record.currency)} to Expense Tracker`,
    );
  }

  // --- Participant & Item Handlers ---
  function handleAddParticipant(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newParticipantName.trim();
    if (!trimmed) return;
    const next: Participant = { id: makeId("p"), name: trimmed };
    setBill((prev) => ({
      ...prev,
      participants: [...prev.participants, next],
    }));
    setNewParticipantName("");
  }

  function handleRemoveParticipant(id: string) {
    setBill((prev) => ({
      ...prev,
      participants: prev.participants.filter((p) => p.id !== id),
      items: prev.items.map((item) => ({
        ...item,
        assignedTo: item.assignedTo.filter((pid) => pid !== id),
      })),
      payments: prev.payments.filter((pay) => pay.participantId !== id),
    }));
  }

  function handleUpdatePayment(participantId: string, rawAmount: string) {
    const minor = parseMoneyToMinor(rawAmount) ?? 0;
    setBill((prev) => {
      const others = prev.payments.filter(
        (p) => p.participantId !== participantId,
      );
      if (minor <= 0) {
        return { ...prev, payments: others };
      }
      return {
        ...prev,
        payments: [...others, { participantId, paidMinor: minor }],
      };
    });
  }

  function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    const name = newItemName.trim();
    const minor = parseMoneyToMinor(newItemPrice);
    if (!name || minor === null || minor <= 0) return;
    const item: BillLineItem = {
      id: makeId("item"),
      name,
      amountMinor: minor,
      assignedTo: [],
    };
    setBill((prev) => ({ ...prev, items: [...prev.items, item] }));
    setNewItemName("");
    setNewItemPrice("");
  }

  function handleRemoveItem(id: string) {
    setBill((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }));
  }

  function toggleItemAssignee(itemId: string, participantId: string) {
    setBill((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) return item;
        const exists = item.assignedTo.includes(participantId);
        return {
          ...item,
          assignedTo: exists
            ? item.assignedTo.filter((id) => id !== participantId)
            : [...item.assignedTo, participantId],
        };
      }),
    }));
  }

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(chatSummary);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      showToast("Clipboard unavailable — please copy manually.");
    }
  }

  function saveShareToExpenses(participantName: string, amountMinor: number) {
    const record: ExpenseRecord = {
      id: makeId("exp"),
      merchant: bill.title || "Split Bill",
      dateIso: bill.dateIso,
      category: "food",
      amountMinor,
      currency: bill.currency,
      source: "split_bill",
      notes: `${participantName}'s share`,
    };
    setExpenses((prev) => [record, ...prev]);
    showToast(
      `Saved ${participantName}'s share (${formatMinorAmount(amountMinor, bill.currency)})`,
    );
  }

  function handleAddManualExpense(e: React.FormEvent) {
    e.preventDefault();
    const merchant = manualMerchant.trim();
    const minor = parseMoneyToMinor(manualAmount);
    if (!merchant || minor === null || minor <= 0) return;

    const record: ExpenseRecord = {
      id: makeId("exp"),
      merchant,
      dateIso: manualDate,
      category: manualCategory,
      amountMinor: minor,
      currency: bill.currency,
      source: "manual",
    };
    setExpenses((prev) => [record, ...prev]);
    setManualMerchant("");
    setManualAmount("");
    showToast(`Added expense: ${merchant}`);
  }

  const fmt = (minor: number) => formatMinorAmount(minor, bill.currency);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white">
                SlipSplit
              </h1>
              <p className="text-xs text-slate-400">
                Slip OCR • Satang-Exact Bill Splitter • Expense Tracker
              </p>
            </div>
          </div>

          <nav
            aria-label="Primary workspace views"
            className="flex rounded-xl border border-slate-800 bg-slate-900 p-1"
          >
            <button
              type="button"
              onClick={() => setActiveTab("splitter")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
                activeTab === "splitter"
                  ? "bg-emerald-500 text-slate-950 shadow"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <Calculator className="h-4 w-4" />
              Slip &amp; Bill Splitter
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("tracker")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
                activeTab === "tracker"
                  ? "bg-emerald-500 text-slate-950 shadow"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <PieChart className="h-4 w-4" />
              Expense Tracker
              <span className="rounded-full bg-slate-950/20 px-1.5 py-0.5 text-xs">
                {expenses.length}
              </span>
            </button>
          </nav>
        </div>
      </header>

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed right-4 bottom-4 z-50 rounded-xl border border-emerald-500/40 bg-slate-900 px-4 py-2.5 text-sm font-medium text-emerald-300 shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === "splitter" ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* LEFT COLUMN: Slip Intake + Bill Editor */}
            <div className="space-y-6 lg:col-span-7">
              {/* Slip & Receipt Intake Card */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                    <Sparkles className="h-4 w-4 text-emerald-400" />
                    1. Slip &amp; Receipt Intake (Demo / OCR / Paste)
                  </h2>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20">
                    <Upload className="h-3.5 w-3.5" />
                    Scan Slip Image (OCR)
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* One-click Sample Slips */}
                <div className="mt-3 flex flex-wrap gap-2">
                  {SAMPLE_SLIPS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => setRawSlipText(sample.rawText)}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                    >
                      Load: {sample.label}
                    </button>
                  ))}
                </div>

                {ocrStatus && (
                  <div className="mt-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-200">
                    <div className="flex justify-between">
                      <span>OCR: {ocrStatus}</span>
                      <span>{ocrProgress}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-sky-400 transition-all"
                        style={{ width: `${ocrProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {ocrError && (
                  <p className="mt-2 text-xs text-rose-400">{ocrError}</p>
                )}

                <textarea
                  aria-label="Raw slip or receipt text"
                  rows={5}
                  value={rawSlipText}
                  onChange={(e) => setRawSlipText(e.target.value)}
                  placeholder="Paste receipt or bank slip text here, or upload a slip image above..."
                  className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                />

                {/* Parsed Preview Strip */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">
                        {parsedSlip.merchant}
                      </span>
                      {parsedSlip.dateIso && (
                        <span className="text-slate-400">
                          ({parsedSlip.dateIso})
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          parsedSlip.confidence === "high"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : parsedSlip.confidence === "medium"
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {parsedSlip.confidence} confidence
                      </span>
                    </div>
                    <p className="text-slate-400">
                      {parsedSlip.items.length} item(s) • Total:{" "}
                      <span className="font-medium text-emerald-300">
                        {parsedSlip.totalMinor !== null
                          ? fmt(parsedSlip.totalMinor)
                          : "—"}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={applyParsedSlipToBill}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                    >
                      Load into Splitter
                    </button>
                    <button
                      type="button"
                      disabled={parsedSlip.totalMinor === null}
                      onClick={saveParsedSlipToExpenses}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 disabled:opacity-40"
                    >
                      Save to Expenses
                    </button>
                  </div>
                </div>
              </section>

              {/* Bill Settings, Tax & Participants */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                  <Users className="h-4 w-4 text-sky-400" />
                  2. Bill Details, Tax &amp; Participants
                </h2>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    aria-label="Bill title"
                    value={bill.title}
                    onChange={(e) =>
                      setBill((prev) => ({ ...prev, title: e.target.value }))
                    }
                    placeholder="Bill Title"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <input
                    type="date"
                    aria-label="Bill date"
                    value={bill.dateIso}
                    onChange={(e) =>
                      setBill((prev) => ({ ...prev, dateIso: e.target.value }))
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <select
                    aria-label="Currency"
                    value={bill.currency}
                    onChange={(e) =>
                      setBill((prev) => ({
                        ...prev,
                        currency: e.target.value as CurrencyCode,
                      }))
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="THB">THB (฿)</option>
                    <option value="USD">USD ($)</option>
                    <option value="INR">INR (₹)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </div>

                {/* Tax Controls */}
                <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                  <label className="flex items-center gap-2">
                    <span className="text-slate-400">Service Charge %</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={1}
                      value={bill.tax.serviceChargePercent}
                      onChange={(e) =>
                        setBill((prev) => ({
                          ...prev,
                          tax: {
                            ...prev.tax,
                            serviceChargePercent: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-center text-white"
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="text-slate-400">VAT %</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={1}
                      value={bill.tax.vatPercent}
                      onChange={(e) =>
                        setBill((prev) => ({
                          ...prev,
                          tax: {
                            ...prev.tax,
                            vatPercent: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-center text-white"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-slate-300">
                    <input
                      type="checkbox"
                      checked={bill.tax.vatCompoundedOnServiceCharge}
                      onChange={(e) =>
                        setBill((prev) => ({
                          ...prev,
                          tax: {
                            ...prev.tax,
                            vatCompoundedOnServiceCharge: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 accent-emerald-500"
                    />
                    Compound VAT on SC
                  </label>
                </div>

                {/* Participants & Upfront Payments */}
                <div className="mt-4 space-y-2">
                  <p className="text-xs font-medium text-slate-400">
                    Participants &amp; Amount Paid Upfront
                  </p>
                  {bill.participants.map((p) => {
                    const paid =
                      bill.payments.find((pay) => pay.participantId === p.id)
                        ?.paidMinor ?? 0;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2"
                      >
                        <span className="text-sm font-medium text-white">
                          {p.name}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400">Paid:</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`Amount paid by ${p.name}`}
                            defaultValue={(paid / 100).toFixed(2)}
                            key={`${p.id}-${paid}`}
                            onBlur={(e) =>
                              handleUpdatePayment(p.id, e.target.value)
                            }
                            className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-right text-xs text-white"
                          />
                          <button
                            type="button"
                            aria-label={`Remove ${p.name}`}
                            onClick={() => handleRemoveParticipant(p.id)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <form
                    onSubmit={handleAddParticipant}
                    className="flex gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={newParticipantName}
                      onChange={(e) => setNewParticipantName(e.target.value)}
                      placeholder="Add friend name..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:border-emerald-500"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </form>
                </div>
              </section>

              {/* Line Items Editor */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                  <FileText className="h-4 w-4 text-violet-400" />
                  3. Line Items (Click names to assign; none = split equally)
                </h2>

                <div className="mt-4 space-y-2.5">
                  {bill.items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-white">
                          {item.name}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm text-emerald-300">
                            {fmt(item.amountMinor)}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${item.name}`}
                            onClick={() => handleRemoveItem(item.id)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {bill.participants.map((p) => {
                          const selected = item.assignedTo.includes(p.id);
                          const isAll = item.assignedTo.length === 0;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => toggleItemAssignee(item.id, p.id)}
                              className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                                selected
                                  ? "bg-emerald-500 text-slate-950"
                                  : isAll
                                    ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                    : "border border-slate-700 bg-slate-900 text-slate-400 hover:text-white"
                              }`}
                            >
                              {p.name}
                            </button>
                          );
                        })}
                        <span className="ml-1 self-center text-[11px] text-slate-500">
                          {item.assignedTo.length === 0
                            ? "(shared by all)"
                            : `(${item.assignedTo.length} selected)`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleAddItem}
                  className="mt-4 flex flex-wrap gap-2"
                >
                  <input
                    type="text"
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder="Item name (e.g., Pad Thai)"
                    className="min-w-[160px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                    placeholder="Price"
                    className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Item
                  </button>
                </form>
              </section>
            </div>

            {/* RIGHT COLUMN: Live Split Summary & Transfers */}
            <div className="space-y-6 lg:col-span-5">
              <section className="sticky top-6 rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 shadow-xl">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">
                    Live Split Summary
                  </h2>
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy for Chat
                      </>
                    )}
                  </button>
                </div>

                {/* Totals Breakdown */}
                <dl className="mt-4 space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-sm">
                  <div className="flex justify-between text-slate-400">
                    <dt>Subtotal</dt>
                    <dd className="font-mono">
                      {fmt(splitSummary.subtotalMinor)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <dt>Service Charge ({bill.tax.serviceChargePercent}%)</dt>
                    <dd className="font-mono">
                      {fmt(splitSummary.serviceChargeMinor)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <dt>VAT ({bill.tax.vatPercent}%)</dt>
                    <dd className="font-mono">{fmt(splitSummary.vatMinor)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-800 pt-2 text-base font-bold text-white">
                    <dt>Grand Total</dt>
                    <dd className="font-mono text-emerald-400">
                      {fmt(splitSummary.grandTotalMinor)}
                    </dd>
                  </div>
                </dl>

                {/* Per Person Breakdown */}
                <div className="mt-5">
                  <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    Per Person Breakdown
                  </h3>
                  <div className="mt-2 space-y-2">
                    {splitSummary.shares.map((share) => (
                      <div
                        key={share.participantId}
                        className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/50 px-3.5 py-2.5"
                      >
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {share.name}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Sub {fmt(share.subtotalMinor)} + Tax{" "}
                            {fmt(share.serviceChargeMinor + share.vatMinor)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono text-sm font-bold text-white">
                            {fmt(share.totalOwedMinor)}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              saveShareToExpenses(
                                share.name,
                                share.totalOwedMinor,
                              )
                            }
                            className="text-[11px] font-medium text-emerald-400 hover:underline"
                          >
                            + Save to Expenses
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Minimal Transfers */}
                <div className="mt-5">
                  <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    Minimal Transfers ({splitSummary.transfers.length})
                  </h3>
                  {splitSummary.transfers.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs text-emerald-300">
                      All settled! No transfers needed.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {splitSummary.transfers.map((t, idx) => (
                        <li
                          key={`${t.fromParticipantId}-${t.toParticipantId}-${idx}`}
                          className="flex items-center justify-between rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-sm"
                        >
                          <span className="text-slate-200">
                            <strong className="text-white">{t.fromName}</strong>{" "}
                            →{" "}
                            <strong className="text-white">{t.toName}</strong>
                          </span>
                          <span className="font-mono font-bold text-sky-300">
                            {fmt(t.amountMinor)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Chat Preview */}
                <details className="mt-5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                  <summary className="cursor-pointer font-medium text-slate-300">
                    Preview Chat Summary Text
                  </summary>
                  <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-slate-300">
                    {chatSummary}
                  </pre>
                </details>
              </section>
            </div>
          </div>
        ) : (
          /* TAB 2: PERSONAL EXPENSE TRACKER */
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-5">
              {/* Budget Card */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">
                    Monthly Budget
                  </h2>
                  <label className="flex items-center gap-1.5 text-xs text-slate-400">
                    Limit:
                    <input
                      type="number"
                      step="100"
                      min="0"
                      value={Math.round(monthlyBudgetMinor / 100)}
                      onChange={(e) =>
                        setMonthlyBudgetMinor(
                          Math.max(0, Number(e.target.value) || 0) * 100,
                        )
                      }
                      className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-right text-white"
                    />
                  </label>
                </div>

                <div className="mt-4 flex items-baseline justify-between">
                  <span className="font-mono text-2xl font-bold text-white">
                    {fmt(budgetStatus.spentMinor)}
                  </span>
                  <span className="text-xs text-slate-400">
                    {budgetStatus.percentUsed}% of{" "}
                    {fmt(budgetStatus.budgetMinor)}
                  </span>
                </div>

                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      budgetStatus.level === "exceeded"
                        ? "bg-rose-500"
                        : budgetStatus.level === "warning"
                          ? "bg-amber-400"
                          : "bg-emerald-500"
                    }`}
                    style={{
                      width: `${Math.min(100, budgetStatus.percentUsed)}%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-400">
                  {budgetStatus.remainingMinor >= 0
                    ? `Remaining: ${fmt(budgetStatus.remainingMinor)}`
                    : `Over budget by ${fmt(-budgetStatus.remainingMinor)}`}
                </p>
              </section>

              {/* Category Breakdown */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="text-base font-semibold text-white">
                  Spending by Category
                </h2>
                <div className="mt-4 space-y-3">
                  {categoryTotals.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No expenses recorded yet.
                    </p>
                  ) : (
                    categoryTotals.map((cat) => (
                      <div key={cat.category}>
                        <div className="flex justify-between text-xs">
                          <span className="capitalize text-slate-200">
                            {cat.category} ({cat.count})
                          </span>
                          <span className="font-mono text-slate-300">
                            {fmt(cat.totalMinor)} ({cat.percentage}%)
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-violet-500"
                            style={{ width: `${cat.percentage}%` }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Quick Add Expense */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="text-base font-semibold text-white">
                  Quick Add Expense
                </h2>
                <form
                  onSubmit={handleAddManualExpense}
                  className="mt-3 space-y-3"
                >
                  <input
                    type="text"
                    value={manualMerchant}
                    onChange={(e) => setManualMerchant(e.target.value)}
                    placeholder="Merchant or description"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={manualAmount}
                      onChange={(e) => setManualAmount(e.target.value)}
                      placeholder="Amount"
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <select
                      value={manualCategory}
                      onChange={(e) =>
                        setManualCategory(e.target.value as ExpenseCategory)
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    >
                      {EXPENSE_CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={manualDate}
                      onChange={(e) => setManualDate(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                </form>
              </section>
            </div>

            {/* Expense History List & Export */}
            <div className="lg:col-span-7">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-white">
                    Expense History
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(
                          exportExpensesToCsv(expenses),
                          "slipsplit-expenses.csv",
                          "text/csv;charset=utf-8",
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500"
                    >
                      <Download className="h-3.5 w-3.5" /> Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(
                          exportExpensesToJson(expenses),
                          "slipsplit-expenses.json",
                          "application/json",
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500"
                    >
                      <Download className="h-3.5 w-3.5" /> Export JSON
                    </button>
                  </div>
                </div>

                {/* Category Filter Pills */}
                <div className="mt-4 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter("all")}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      categoryFilter === "all"
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-slate-800 text-slate-300 hover:text-white"
                    }`}
                  >
                    All ({expenses.length})
                  </button>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setCategoryFilter(c.value)}
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        categoryFilter === c.value
                          ? "bg-emerald-500 text-slate-950"
                          : "bg-slate-800 text-slate-300 hover:text-white"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <div className="mt-4 space-y-2">
                  {filteredExpenses.length === 0 ? (
                    <p className="rounded-xl border border-slate-800 bg-slate-950/50 p-6 text-center text-sm text-slate-400">
                      No expenses in this category yet.
                    </p>
                  ) : (
                    filteredExpenses.map((exp) => (
                      <div
                        key={exp.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {exp.merchant}
                          </p>
                          <p className="text-xs text-slate-400">
                            {exp.dateIso} •{" "}
                            <span className="capitalize">{exp.category}</span> •{" "}
                            {exp.source}
                            {exp.notes ? ` — ${exp.notes}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-bold text-emerald-300">
                            {formatMinorAmount(exp.amountMinor, exp.currency)}
                          </span>
                          <button
                            type="button"
                            aria-label={`Delete ${exp.merchant}`}
                            onClick={() =>
                              setExpenses((prev) =>
                                prev.filter((item) => item.id !== exp.id),
                              )
                            }
                            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
