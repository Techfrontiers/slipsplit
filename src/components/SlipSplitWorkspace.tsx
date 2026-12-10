"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  PieChart,
  Plus,
  Receipt,
  Trash2,
  UserPlus,
  Wallet,
  X,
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

const AVATAR_STYLES = [
  "bg-teal-100 text-teal-800 border-teal-200",
  "bg-indigo-100 text-indigo-800 border-indigo-200",
  "bg-amber-100 text-amber-800 border-amber-200",
  "bg-rose-100 text-rose-800 border-rose-200",
  "bg-sky-100 text-sky-800 border-sky-200",
  "bg-violet-100 text-violet-800 border-violet-200",
];

const CATEGORY_BADGES: Record<ExpenseCategory, { label: string; color: string }> = {
  food: { label: "อาหารและเครื่องดื่ม", color: "bg-orange-50 text-orange-700 border-orange-200" },
  transport: { label: "เดินทาง", color: "bg-sky-50 text-sky-700 border-sky-200" },
  shopping: { label: "ช้อปปิ้ง", color: "bg-pink-50 text-pink-700 border-pink-200" },
  utilities: { label: "ค่าใช้จ่าย/บิล", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  entertainment: { label: "บันเทิง", color: "bg-purple-50 text-purple-700 border-purple-200" },
  health: { label: "สุขภาพ", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  other: { label: "อื่น ๆ", color: "bg-slate-100 text-slate-700 border-slate-200" },
};

const INITIAL_BILL: BillInput = {
  id: "bill-initial",
  title: "Kuro Shabu Siam",
  dateIso: "2026-12-09",
  currency: "THB",
  participants: [
    { id: "p-alice", name: "มิ้นท์" },
    { id: "p-bob", name: "บีม" },
    { id: "p-carol", name: "แพรว" },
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
};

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

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "?";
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

export default function SlipSplitWorkspace() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("splitter");

  // --- Slip Intake / OCR Drawer State ---
  const [showPasteDrawer, setShowPasteDrawer] = useState(false);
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
  const [showMultiPayer, setShowMultiPayer] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // --- Expense Tracker State (React 19 useSyncExternalStore) ---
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

  function applyTextToBill(text: string) {
    const parsed = parseSlipText(text);
    const nextItems: BillLineItem[] =
      parsed.items.length > 0
        ? parsed.items.map((item) => ({
            id: makeId("item"),
            name: item.name,
            amountMinor: item.amountMinor,
            assignedTo: [],
          }))
        : parsed.totalMinor
          ? [
              {
                id: makeId("item"),
                name: parsed.merchant,
                amountMinor: parsed.totalMinor,
                assignedTo: [],
              },
            ]
          : [];

    const hasServiceCharge = /service\s*charge|ค่าบริการ/i.test(text);
    const hasVat = /\bvat\b|ภาษี/i.test(text);
    const firstPayerId = bill.participants[0]?.id;

    const nextPayments: PaymentContribution[] =
      firstPayerId && parsed.totalMinor
        ? [{ participantId: firstPayerId, paidMinor: parsed.totalMinor }]
        : bill.payments;

    setBill((prev) => ({
      ...prev,
      title: parsed.merchant,
      dateIso: parsed.dateIso ?? prev.dateIso,
      items: nextItems.length > 0 ? nextItems : prev.items,
      payments: nextPayments,
      tax: {
        serviceChargePercent: hasServiceCharge ? 10 : 0,
        vatPercent: hasVat ? 7 : 0,
        vatCompoundedOnServiceCharge: true,
      },
    }));
    showToast(`โหลดบิล "${parsed.merchant}" เรียบร้อย`);
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrError(null);
    setOcrStatus("กำลังอ่านข้อความจากรูปสลิป...");
    setOcrProgress(8);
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
      applyTextToBill(text);
      setShowPasteDrawer(true);
    } catch (err) {
      setOcrError(
        err instanceof Error ? err.message : "ไม่สามารถสแกนรูปภาพได้",
      );
      setOcrStatus(null);
      setOcrProgress(0);
    } finally {
      e.target.value = "";
    }
  }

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
      notes: "นำเข้าจากสลิป",
    };
    setExpenses((prev) => [record, ...prev]);
    showToast(
      `บันทึกรายจ่าย ${formatMinorAmount(record.amountMinor, record.currency)} แล้ว`,
    );
  }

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

  function setSingleFullPayer(participantId: string) {
    setBill((prev) => ({
      ...prev,
      payments: [{ participantId, paidMinor: splitSummary.grandTotalMinor }],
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
      showToast("คัดลอกสรุปยอดแล้ว พร้อมวางส่งในแชต");
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      showToast("ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาก๊อปจากกล่องตัวอย่าง");
    }
  }

  function saveShareToExpenses(participantName: string, amountMinor: number) {
    const record: ExpenseRecord = {
      id: makeId("exp"),
      merchant: bill.title || "หารบิล",
      dateIso: bill.dateIso,
      category: "food",
      amountMinor,
      currency: bill.currency,
      source: "split_bill",
      notes: `ส่วนของ ${participantName}`,
    };
    setExpenses((prev) => [record, ...prev]);
    showToast(
      `บันทึกส่วนของ ${participantName} (${formatMinorAmount(amountMinor, bill.currency)}) แล้ว`,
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
    showToast(`เพิ่มรายจ่าย "${merchant}" แล้ว`);
  }

  const fmt = (minor: number) => formatMinorAmount(minor, bill.currency);

  const primaryPayerId =
    bill.payments.length === 1 ? bill.payments[0]?.participantId : null;

  const avatarIndexById = useMemo(() => {
    const map = new Map<string, number>();
    bill.participants.forEach((p, idx) => map.set(p.id, idx));
    return map;
  }, [bill.participants]);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900">
      {/* Clean Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
              <Receipt className="h-4.5 w-4.5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">
                SlipSplit
              </h1>
              <p className="text-[11px] text-slate-500">
                หารบิลจากสลิปและบันทึกรายจ่าย
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <nav
              aria-label="Primary workspace views"
              className="flex rounded-xl bg-slate-100 p-1"
            >
              <button
                type="button"
                onClick={() => setActiveTab("splitter")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                  activeTab === "splitter"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Wallet className="h-4 w-4 text-teal-700" />
                หารบิล
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("tracker")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                  activeTab === "tracker"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <PieChart className="h-4 w-4 text-teal-700" />
                รายจ่ายของฉัน
                <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-700">
                  {expenses.length}
                </span>
              </button>
            </nav>

            <select
              aria-label="Currency"
              value={bill.currency}
              onChange={(e) =>
                setBill((prev) => ({
                  ...prev,
                  currency: e.target.value as CurrencyCode,
                }))
              }
              className="hidden rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-300 focus:border-teal-600 focus:outline-none sm:block"
            >
              <option value="THB">฿ THB</option>
              <option value="USD">$ USD</option>
              <option value="INR">₹ INR</option>
              <option value="EUR">€ EUR</option>
            </select>
          </div>
        </div>
      </header>

      {/* Subtle Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed right-4 bottom-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg"
        >
          <Check className="h-4 w-4 text-teal-400" />
          {toastMessage}
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === "splitter" ? (
          <div className="space-y-5">
            {/* Compact Action Bar: Scan Slip / Paste Text / Quick Examples */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800">
                    <Camera className="h-4 w-4" />
                    สแกนรูปสลิป / ใบเสร็จ
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowPasteDrawer((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    <ClipboardPaste className="h-4 w-4 text-slate-500" />
                    วางข้อความสลิป
                    {showPasteDrawer ? (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </button>
                </div>

                {/* Quick Example Receipts */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-400">ลองโหลดตัวอย่าง:</span>
                  {SAMPLE_SLIPS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        setRawSlipText(sample.rawText);
                        applyTextToBill(sample.rawText);
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                    >
                      {sample.id === "thai-shabu-receipt"
                        ? "บิลชาบู (SC+VAT)"
                        : sample.id === "thai-bank-slip"
                          ? "สลิปพร้อมเพย์"
                          : "ใบเสร็จคาเฟ่"}
                    </button>
                  ))}
                </div>
              </div>

              {/* OCR Progress Bar */}
              {ocrStatus && (
                <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-900">
                  <div className="flex justify-between font-medium">
                    <span>{ocrStatus}</span>
                    <span className="tabular-nums">{ocrProgress}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-teal-200">
                    <div
                      className="h-full bg-teal-700 transition-all"
                      style={{ width: `${ocrProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {ocrError && (
                <p className="mt-2 text-xs font-medium text-rose-600">
                  {ocrError}
                </p>
              )}

              {/* Collapsible Paste Drawer (cleanly hidden until needed) */}
              {showPasteDrawer && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="raw-slip-input"
                      className="text-xs font-semibold text-slate-700"
                    >
                      ข้อความจากสลิป / ใบเสร็จ (แก้ไขได้)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPasteDrawer(false)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                      aria-label="ปิดกล่องวางข้อความ"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <textarea
                    id="raw-slip-input"
                    aria-label="Raw slip or receipt text"
                    rows={4}
                    value={rawSlipText}
                    onChange={(e) => setRawSlipText(e.target.value)}
                    placeholder="วางข้อความใบเสร็จหรือสลิปโอนเงินที่นี่..."
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-slate-600">
                      <span className="font-semibold text-slate-900">
                        {parsedSlip.merchant}
                      </span>
                      {parsedSlip.dateIso && <span>• {parsedSlip.dateIso}</span>}
                      <span>
                        • ยอดรวม{" "}
                        <strong className="tabular-nums text-teal-700">
                          {parsedSlip.totalMinor !== null
                            ? fmt(parsedSlip.totalMinor)
                            : "—"}
                        </strong>
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => applyTextToBill(rawSlipText)}
                        className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        นำไปหารบิล
                      </button>
                      <button
                        type="button"
                        disabled={parsedSlip.totalMinor === null}
                        onClick={saveParsedSlipToExpenses}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        บันทึกเป็นรายจ่ายเลย
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Main 2-Column Workspace */}
            <div className="grid gap-6 lg:grid-cols-12">
              {/* LEFT: Bill Details, Friends & Line Items */}
              <div className="space-y-5 lg:col-span-7">
                {/* Bill Title, Date & Friends Card */}
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      aria-label="Bill title"
                      value={bill.title}
                      onChange={(e) =>
                        setBill((prev) => ({ ...prev, title: e.target.value }))
                      }
                      placeholder="ชื่อมื้ออาหารหรือร้านค้า"
                      className="min-w-[200px] flex-1 rounded-xl border border-transparent bg-slate-50 px-3.5 py-2 text-base font-bold text-slate-900 transition hover:border-slate-200 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <input
                      type="date"
                      aria-label="Bill date"
                      value={bill.dateIso}
                      onChange={(e) =>
                        setBill((prev) => ({ ...prev, dateIso: e.target.value }))
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  {/* Friends Chips */}
                  <div className="mt-5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                        คนร่วมหาร ({bill.participants.length} คน)
                      </h2>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {bill.participants.map((p, idx) => {
                        const avatarStyle =
                          AVATAR_STYLES[idx % AVATAR_STYLES.length];
                        return (
                          <span
                            key={p.id}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pr-2 pl-1.5 text-sm font-medium text-slate-800 shadow-2xs"
                          >
                            <span
                              className={`flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold ${avatarStyle}`}
                            >
                              {getInitial(p.name)}
                            </span>
                            {p.name}
                            <button
                              type="button"
                              aria-label={`ลบ ${p.name}`}
                              onClick={() => handleRemoveParticipant(p.id)}
                              className="ml-0.5 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        );
                      })}

                      <form
                        onSubmit={handleAddParticipant}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={newParticipantName}
                          onChange={(e) => setNewParticipantName(e.target.value)}
                          placeholder="+ เพิ่มชื่อเพื่อน"
                          className="w-32 rounded-full border border-dashed border-slate-300 bg-slate-50 px-3 py-1 text-sm text-slate-800 placeholder:text-slate-400 focus:w-40 focus:border-teal-600 focus:bg-white focus:outline-none"
                        />
                        {newParticipantName.trim() && (
                          <button
                            type="submit"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-teal-700 text-white hover:bg-teal-800"
                            aria-label="เพิ่มเพื่อน"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </form>
                    </div>
                  </div>

                  {/* Who Paid Upfront (Simple 1-click default + Multi-payer toggle) */}
                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                        ใครออกเงินจ่ายไปก่อน?
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowMultiPayer((v) => !v)}
                        className="text-xs font-medium text-teal-700 hover:underline"
                      >
                        {showMultiPayer
                          ? "กลับไปเลือกคนจ่ายคนเดียว"
                          : "มีหลายคนช่วยกันจ่าย?"}
                      </button>
                    </div>

                    {!showMultiPayer ? (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {bill.participants.map((p) => {
                          const isSelected = primaryPayerId === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setSingleFullPayer(p.id)}
                              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                                isSelected
                                  ? "border-teal-700 bg-teal-50 text-teal-800"
                                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                              }`}
                            >
                              {p.name} จ่ายเต็มบิล
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                        {bill.participants.map((p) => {
                          const paid =
                            bill.payments.find(
                              (pay) => pay.participantId === p.id,
                            )?.paidMinor ?? 0;
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                            >
                              <span className="text-sm font-medium text-slate-800">
                                {p.name}
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                aria-label={`ยอดที่ ${p.name} จ่ายก่อน`}
                                defaultValue={(paid / 100).toFixed(2)}
                                key={`${p.id}-${paid}`}
                                onBlur={(e) =>
                                  handleUpdatePayment(p.id, e.target.value)
                                }
                                className="tabular-nums w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-right text-sm font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>

                {/* Line Items & Tax Card */}
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      รายการอาหาร / สินค้า
                    </h2>
                    <span className="text-xs text-slate-400">
                      แตะชื่อเพื่อนเพื่อหารเฉพาะคนสั่ง (ไม่เลือก = หารทุกคน)
                    </span>
                  </div>

                  <div className="mt-4 divide-y divide-slate-100">
                    {bill.items.map((item) => (
                      <div key={item.id} className="py-3 first:pt-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {item.name}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums text-sm font-bold text-slate-900">
                              {fmt(item.amountMinor)}
                            </span>
                            <button
                              type="button"
                              aria-label={`ลบ ${item.name}`}
                              onClick={() => handleRemoveItem(item.id)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {bill.participants.map((p, idx) => {
                            const selected = item.assignedTo.includes(p.id);
                            const isAll = item.assignedTo.length === 0;
                            const avatarStyle =
                              AVATAR_STYLES[idx % AVATAR_STYLES.length];
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => toggleItemAssignee(item.id, p.id)}
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                                  selected
                                    ? `${avatarStyle} ring-1 ring-slate-900/10`
                                    : isAll
                                      ? "border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-300"
                                      : "border-slate-200 bg-white text-slate-400 hover:text-slate-700"
                                }`}
                              >
                                {p.name}
                              </button>
                            );
                          })}
                          <span className="ml-1 text-[11px] text-slate-400">
                            {item.assignedTo.length === 0
                              ? "• หารทุกคน"
                              : `• หาร ${item.assignedTo.length} คน`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Add Item Form */}
                  <form
                    onSubmit={handleAddItem}
                    className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4"
                  >
                    <input
                      type="text"
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      placeholder="เพิ่มรายการ (เช่น ผัดไทย, น้ำเปล่า)"
                      className="min-w-[160px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={newItemPrice}
                      onChange={(e) => setNewItemPrice(e.target.value)}
                      placeholder="ราคา"
                      className="tabular-nums w-28 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-right text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" /> เพิ่ม
                    </button>
                  </form>

                  {/* Tax Bar */}
                  <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    <label className="flex items-center gap-1.5 font-medium">
                      Service Charge %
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
                        className="tabular-nums w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center font-semibold text-slate-900"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 font-medium">
                      VAT %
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
                        className="tabular-nums w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center font-semibold text-slate-900"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-600">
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
                        className="h-4 w-4 rounded accent-teal-700"
                      />
                      คิด VAT ทบ Service Charge (17.7%)
                    </label>
                  </div>
                </section>
              </div>

              {/* RIGHT: Clean Paper-Receipt Summary */}
              <div className="lg:col-span-5">
                <section className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                        ยอดรวมสุทธิ
                      </p>
                      <p className="tabular-nums mt-0.5 text-3xl font-bold tracking-tight text-slate-900">
                        {fmt(splitSummary.grandTotalMinor)}
                      </p>
                    </div>
                    <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">
                      {bill.items.length} รายการ
                    </span>
                  </div>

                  {/* Subtotal / SC / VAT Receipt Breakdown */}
                  <dl className="mt-4 space-y-1.5 border-y border-dashed border-slate-200 py-3 text-xs text-slate-600">
                    <div className="flex justify-between">
                      <dt>ค่าอาหารรวม (Subtotal)</dt>
                      <dd className="tabular-nums font-medium text-slate-800">
                        {fmt(splitSummary.subtotalMinor)}
                      </dd>
                    </div>
                    {splitSummary.serviceChargeMinor > 0 && (
                      <div className="flex justify-between">
                        <dt>Service Charge ({bill.tax.serviceChargePercent}%)</dt>
                        <dd className="tabular-nums font-medium text-slate-800">
                          {fmt(splitSummary.serviceChargeMinor)}
                        </dd>
                      </div>
                    )}
                    {splitSummary.vatMinor > 0 && (
                      <div className="flex justify-between">
                        <dt>VAT ({bill.tax.vatPercent}%)</dt>
                        <dd className="tabular-nums font-medium text-slate-800">
                          {fmt(splitSummary.vatMinor)}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {/* Settlement Transfers (Top Priority!) */}
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      สรุปการโอนเงิน ({splitSummary.transfers.length} รายการ)
                    </h3>
                    {splitSummary.transfers.length === 0 ? (
                      <div className="mt-2 rounded-xl bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-800">
                        เคลียร์ยอดครบแล้ว ไม่มีรายการที่ต้องโอนเพิ่ม
                      </div>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {splitSummary.transfers.map((t, idx) => {
                          const fromIdx =
                            avatarIndexById.get(t.fromParticipantId) ?? 0;
                          const toIdx =
                            avatarIndexById.get(t.toParticipantId) ?? 1;
                          return (
                            <li
                              key={`${t.fromParticipantId}-${t.toParticipantId}-${idx}`}
                              className="flex items-center justify-between rounded-xl border border-teal-100 bg-teal-50/50 px-3.5 py-2.5"
                            >
                              <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
                                <span
                                  className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold ${
                                    AVATAR_STYLES[fromIdx % AVATAR_STYLES.length]
                                  }`}
                                >
                                  {getInitial(t.fromName)}
                                </span>
                                <span>{t.fromName}</span>
                                <ArrowRight className="h-3.5 w-3.5 text-teal-600" />
                                <span
                                  className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold ${
                                    AVATAR_STYLES[toIdx % AVATAR_STYLES.length]
                                  }`}
                                >
                                  {getInitial(t.toName)}
                                </span>
                                <span>{t.toName}</span>
                              </div>
                              <span className="tabular-nums text-sm font-bold text-teal-800">
                                {fmt(t.amountMinor)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Per Person Breakdown */}
                  <div className="mt-5">
                    <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      ยอดของแต่ละคน
                    </h3>
                    <div className="mt-2 space-y-2">
                      {splitSummary.shares.map((share, idx) => (
                        <div
                          key={share.participantId}
                          className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold ${
                                AVATAR_STYLES[idx % AVATAR_STYLES.length]
                              }`}
                            >
                              {getInitial(share.name)}
                            </span>
                            <div>
                              <p className="text-sm font-semibold text-slate-900">
                                {share.name}
                              </p>
                              <p className="tabular-nums text-[11px] text-slate-500">
                                ค่าอาหาร {fmt(share.subtotalMinor)}
                                {share.serviceChargeMinor + share.vatMinor > 0
                                  ? ` + ภาษี ${fmt(share.serviceChargeMinor + share.vatMinor)}`
                                  : ""}
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="tabular-nums text-sm font-bold text-slate-900">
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
                              className="text-[11px] font-semibold text-teal-700 hover:underline"
                            >
                              + จดเป็นรายจ่ายฉัน
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Primary Share CTA */}
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="h-4 w-4" /> คัดลอกสรุปแล้ว!
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" /> คัดลอกสรุปส่ง LINE / แชต
                      </>
                    )}
                  </button>

                  <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    <summary className="cursor-pointer font-medium text-slate-600">
                      ดูตัวอย่างข้อความที่จะส่ง
                    </summary>
                    <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                      {chatSummary}
                    </pre>
                  </details>
                </section>
              </div>
            </div>
          </div>
        ) : (
          /* TAB 2: CLEAN LIGHT EXPENSE TRACKER */
          <div className="space-y-6">
            {/* Top KPI Cards */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <p className="text-xs font-semibold text-slate-500">
                  รายจ่ายสะสมทั้งหมด
                </p>
                <p className="tabular-nums mt-1.5 text-2xl font-bold text-slate-900">
                  {fmt(budgetStatus.spentMinor)}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  จากทั้งหมด {expenses.length} รายการ
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-500">
                    งบประมาณรายเดือน
                  </p>
                  <label className="flex items-center gap-1 text-xs text-slate-400">
                    ตั้งงบ:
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
                      className="tabular-nums w-20 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-right font-semibold text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </label>
                </div>
                <p
                  className={`tabular-nums mt-1.5 text-2xl font-bold ${
                    budgetStatus.level === "exceeded"
                      ? "text-rose-600"
                      : budgetStatus.level === "warning"
                        ? "text-amber-600"
                        : "text-teal-700"
                  }`}
                >
                  {budgetStatus.remainingMinor >= 0
                    ? `เหลือ ${fmt(budgetStatus.remainingMinor)}`
                    : `เกินงบ ${fmt(-budgetStatus.remainingMinor)}`}
                </p>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      budgetStatus.level === "exceeded"
                        ? "bg-rose-500"
                        : budgetStatus.level === "warning"
                          ? "bg-amber-500"
                          : "bg-teal-600"
                    }`}
                    style={{
                      width: `${Math.min(100, budgetStatus.percentUsed)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <p className="text-xs font-semibold text-slate-500">
                  หมวดที่ใช้จ่ายมากที่สุด
                </p>
                <p className="mt-1.5 text-xl font-bold text-slate-900">
                  {categoryTotals[0]
                    ? CATEGORY_BADGES[categoryTotals[0].category].label
                    : "ยังไม่มีข้อมูล"}
                </p>
                <p className="tabular-nums mt-1 text-xs text-slate-500">
                  {categoryTotals[0]
                    ? `${fmt(categoryTotals[0].totalMinor)} (${categoryTotals[0].percentage}%)`
                    : "—"}
                </p>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left: Quick Add + Category Breakdown */}
              <div className="space-y-5 lg:col-span-5">
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <h2 className="text-sm font-bold text-slate-900">
                    บันทึกรายจ่ายใหม่
                  </h2>
                  <form
                    onSubmit={handleAddManualExpense}
                    className="mt-3 space-y-3"
                  >
                    <input
                      type="text"
                      value={manualMerchant}
                      onChange={(e) => setManualMerchant(e.target.value)}
                      placeholder="ชื่อร้านหรือรายการ (เช่น กาแฟ, BTS)"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={manualAmount}
                        onChange={(e) => setManualAmount(e.target.value)}
                        placeholder="จำนวนเงิน"
                        className="tabular-nums rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                      <select
                        value={manualCategory}
                        onChange={(e) =>
                          setManualCategory(e.target.value as ExpenseCategory)
                        }
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                      >
                        {EXPENSE_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {CATEGORY_BADGES[c.value].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={manualDate}
                        onChange={(e) => setManualDate(e.target.value)}
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                      >
                        <Plus className="h-4 w-4" /> บันทึก
                      </button>
                    </div>
                  </form>
                </section>

                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <h2 className="text-sm font-bold text-slate-900">
                    สัดส่วนตามหมวดหมู่
                  </h2>
                  <div className="mt-4 space-y-3">
                    {categoryTotals.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        ยังไม่มีรายการรายจ่าย
                      </p>
                    ) : (
                      categoryTotals.map((cat) => (
                        <div key={cat.category}>
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-slate-700">
                              {CATEGORY_BADGES[cat.category].label} ({cat.count})
                            </span>
                            <span className="tabular-nums font-semibold text-slate-900">
                              {fmt(cat.totalMinor)} ({cat.percentage}%)
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-teal-600"
                              style={{ width: `${cat.percentage}%` }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>

              {/* Right: History & Export */}
              <div className="lg:col-span-7">
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-bold text-slate-900">
                      ประวัติรายจ่ายล่าสุด
                    </h2>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            exportExpensesToCsv(expenses),
                            "slipsplit-expenses.csv",
                            "text/csv;charset=utf-8",
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5" /> CSV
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
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5" /> JSON
                      </button>
                    </div>
                  </div>

                  {/* Category Filter Pills */}
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCategoryFilter("all")}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        categoryFilter === "all"
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      ทั้งหมด ({expenses.length})
                    </button>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setCategoryFilter(c.value)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                          categoryFilter === c.value
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {CATEGORY_BADGES[c.value].label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-4 divide-y divide-slate-100">
                    {filteredExpenses.length === 0 ? (
                      <p className="py-10 text-center text-sm text-slate-400">
                        ยังไม่มีรายจ่ายในหมวดนี้
                      </p>
                    ) : (
                      filteredExpenses.map((exp) => {
                        const badge = CATEGORY_BADGES[exp.category];
                        return (
                          <div
                            key={exp.id}
                            className="flex items-center justify-between gap-3 py-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-semibold text-slate-900">
                                  {exp.merchant}
                                </p>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.color}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {exp.dateIso}
                                {exp.notes ? ` • ${exp.notes}` : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="tabular-nums text-sm font-bold text-slate-900">
                                {formatMinorAmount(
                                  exp.amountMinor,
                                  exp.currency,
                                )}
                              </span>
                              <button
                                type="button"
                                aria-label={`ลบ ${exp.merchant}`}
                                onClick={() =>
                                  setExpenses((prev) =>
                                    prev.filter((item) => item.id !== exp.id),
                                  )
                                }
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
