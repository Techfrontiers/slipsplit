"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Circle,
  ClipboardPaste,
  Copy,
  Download,
  FileSpreadsheet,
  FolderOpen,
  PieChart,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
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
  BILLS_STORAGE_KEY,
  BUDGET_STORAGE_KEY,
  evaluateBudgetStatus,
  EXPENSE_CATEGORIES,
  EXPENSES_STORAGE_KEY,
  exportExpensesToCsv,
  exportExpensesToJson,
  SAMPLE_BILLS,
  SAMPLE_EXPENSES,
  saveBillsToStorage,
  saveBudgetToStorage,
  saveExpensesToStorage,
  summarizeByCategory,
  type SavedBill,
} from "@/lib/storage/expenseStore";
import type {
  BillLineItem,
  CurrencyCode,
  ExpenseCategory,
  ExpenseRecord,
  Participant,
  PaymentContribution,
} from "@/lib/types";

type ActiveView = "splitter" | "bills" | "expenses";
type ImportModalTab = "upload" | "paste" | "samples";

const AVATAR_STYLES = [
  "bg-teal-100 text-teal-800 border-teal-200",
  "bg-indigo-100 text-indigo-800 border-indigo-200",
  "bg-amber-100 text-amber-800 border-amber-200",
  "bg-rose-100 text-rose-800 border-rose-200",
  "bg-sky-100 text-sky-800 border-sky-200",
  "bg-violet-100 text-violet-800 border-violet-200",
];

const CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; badge: string; stroke: string; dot: string }
> = {
  food: {
    label: "Food & Drinks",
    badge: "bg-orange-50 text-orange-700 border-orange-200",
    stroke: "#f97316",
    dot: "bg-orange-500",
  },
  transport: {
    label: "Transport",
    badge: "bg-sky-50 text-sky-700 border-sky-200",
    stroke: "#0ea5e9",
    dot: "bg-sky-500",
  },
  shopping: {
    label: "Shopping",
    badge: "bg-pink-50 text-pink-700 border-pink-200",
    stroke: "#ec4899",
    dot: "bg-pink-500",
  },
  utilities: {
    label: "Bills & Utilities",
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
    stroke: "#6366f1",
    dot: "bg-indigo-500",
  },
  entertainment: {
    label: "Entertainment",
    badge: "bg-purple-50 text-purple-700 border-purple-200",
    stroke: "#a855f7",
    dot: "bg-purple-500",
  },
  health: {
    label: "Health",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    stroke: "#10b981",
    dot: "bg-emerald-500",
  },
  other: {
    label: "Other",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    stroke: "#64748b",
    dot: "bg-slate-500",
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

function getStorageSnapshot(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

const getRawExpenses = () => getStorageSnapshot(EXPENSES_STORAGE_KEY);
const getRawBudget = () => getStorageSnapshot(BUDGET_STORAGE_KEY);
const getRawBills = () => getStorageSnapshot(BILLS_STORAGE_KEY);
const getServerNull = () => null;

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
  const [activeView, setActiveView] = useState<ActiveView>("splitter");

  // --- Persisted Stores (React 19 useSyncExternalStore) ---
  const rawBillsJson = useSyncExternalStore(
    subscribeToStorage,
    getRawBills,
    getServerNull,
  );
  const rawExpensesJson = useSyncExternalStore(
    subscribeToStorage,
    getRawExpenses,
    getServerNull,
  );
  const rawBudgetStr = useSyncExternalStore(
    subscribeToStorage,
    getRawBudget,
    getServerNull,
  );

  const savedBills = useMemo<SavedBill[]>(() => {
    if (!rawBillsJson) return SAMPLE_BILLS;
    try {
      const parsed: unknown = JSON.parse(rawBillsJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as SavedBill[];
      }
    } catch {
      // fall through
    }
    return SAMPLE_BILLS;
  }, [rawBillsJson]);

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

  const [activeBillId, setActiveBillId] = useState<string>(
    SAMPLE_BILLS[0]?.id ?? "bill-shabu",
  );

  const bill: SavedBill = useMemo(
    () =>
      savedBills.find((b) => b.id === activeBillId) ??
      savedBills[0] ??
      SAMPLE_BILLS[0]!,
    [savedBills, activeBillId],
  );

  function persistBills(next: SavedBill[]) {
    saveBillsToStorage(next);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(STORAGE_EVENT));
    }
  }

  function updateActiveBill(updater: (prev: SavedBill) => SavedBill) {
    const updated = {
      ...updater(bill),
      updatedAtIso: new Date().toISOString(),
    };
    const exists = savedBills.some((b) => b.id === updated.id);
    const next = exists
      ? savedBills.map((b) => (b.id === updated.id ? updated : b))
      : [updated, ...savedBills];
    persistBills(next);
  }

  function setExpenses(updater: (prev: ExpenseRecord[]) => ExpenseRecord[]) {
    saveExpensesToStorage(updater(expenses));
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

  // --- UI State ---
  const [showImportModal, setShowImportModal] = useState(false);
  const [importTab, setImportTab] = useState<ImportModalTab>("upload");
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [rawSlipText, setRawSlipText] = useState<string>(
    SAMPLE_SLIPS[0]?.rawText ?? "",
  );
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [ocrError, setOcrError] = useState<string | null>(null);

  const [newParticipantName, setNewParticipantName] = useState("");
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [showMultiPayer, setShowMultiPayer] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Expenses View State
  const [manualMerchant, setManualMerchant] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualCategory, setManualCategory] = useState<ExpenseCategory>("food");
  const [manualDate, setManualDate] = useState("2026-12-10");
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | "all">(
    "all",
  );
  const [expenseSearch, setExpenseSearch] = useState("");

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
  const filteredExpenses = useMemo(() => {
    const q = expenseSearch.trim().toLowerCase();
    return expenses.filter((e) => {
      if (categoryFilter !== "all" && e.category !== categoryFilter) {
        return false;
      }
      if (
        q &&
        !e.merchant.toLowerCase().includes(q) &&
        !(e.notes ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, categoryFilter, expenseSearch]);

  const settledSet = useMemo(
    () => new Set(bill.settledTransferKeys ?? []),
    [bill.settledTransferKeys],
  );

  const settledCount = useMemo(
    () =>
      splitSummary.transfers.filter((t) =>
        settledSet.has(`${t.fromParticipantId}->${t.toParticipantId}`),
      ).length,
    [splitSummary.transfers, settledSet],
  );

  const fmt = (minor: number, currency: CurrencyCode = bill.currency) =>
    formatMinorAmount(minor, currency);

  const primaryPayerId =
    bill.payments.length === 1 ? bill.payments[0]?.participantId : null;

  const avatarIndexById = useMemo(() => {
    const map = new Map<string, number>();
    bill.participants.forEach((p, idx) => map.set(p.id, idx));
    return map;
  }, [bill.participants]);

  function showToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  }

  // --- Multi-Bill Actions ---
  function handleCreateNewBill() {
    const fresh: SavedBill = {
      id: makeId("bill"),
      title: "New Group Bill",
      dateIso: new Date().toISOString().slice(0, 10),
      currency: bill.currency,
      participants: [
        { id: makeId("p"), name: "You" },
        { id: makeId("p"), name: "Friend" },
      ],
      items: [],
      payments: [],
      tax: {
        serviceChargePercent: 10,
        vatPercent: 7,
        vatCompoundedOnServiceCharge: true,
      },
      settledTransferKeys: [],
      updatedAtIso: new Date().toISOString(),
    };
    persistBills([fresh, ...savedBills]);
    setActiveBillId(fresh.id);
    setActiveView("splitter");
    showToast("Created a new blank bill");
  }

  function handleDeleteBill(id: string) {
    const remaining = savedBills.filter((b) => b.id !== id);
    if (remaining.length === 0) {
      persistBills(SAMPLE_BILLS);
      setActiveBillId(SAMPLE_BILLS[0]!.id);
    } else {
      persistBills(remaining);
      if (activeBillId === id) {
        setActiveBillId(remaining[0]!.id);
      }
    }
    showToast("Bill removed");
  }

  function toggleTransferSettled(fromId: string, toId: string) {
    const key = `${fromId}->${toId}`;
    updateActiveBill((prev) => {
      const current = new Set(prev.settledTransferKeys ?? []);
      if (current.has(key)) {
        current.delete(key);
      } else {
        current.add(key);
      }
      return { ...prev, settledTransferKeys: [...current] };
    });
  }

  // --- Receipt Import / OCR Actions ---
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

    updateActiveBill((prev) => ({
      ...prev,
      title: parsed.merchant,
      dateIso: parsed.dateIso ?? prev.dateIso,
      items: nextItems.length > 0 ? nextItems : prev.items,
      payments: nextPayments,
      settledTransferKeys: [],
      tax: {
        serviceChargePercent: hasServiceCharge ? 10 : 0,
        vatPercent: hasVat ? 7 : 0,
        vatCompoundedOnServiceCharge: true,
      },
    }));
    setShowImportModal(false);
    setActiveView("splitter");
    showToast(`Imported "${parsed.merchant}" into active bill`);
  }

  async function processOcrFile(file: File) {
    setOcrError(null);
    setOcrStatus("Scanning receipt image...");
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
      setImportTab("paste");
      showToast("Receipt scanned — review and click Load into Splitter");
    } catch (err) {
      setOcrError(
        err instanceof Error ? err.message : "Unable to scan receipt image.",
      );
      setOcrStatus(null);
      setOcrProgress(0);
    }
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      void processOcrFile(file);
    }
    e.target.value = "";
  }

  function handleFileDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      void processOcrFile(file);
    }
  }

  function saveParsedSlipToExpenses() {
    if (!parsedSlip.totalMinor) return;
    const record: ExpenseRecord = {
      id: makeId("exp"),
      merchant: parsedSlip.merchant,
      dateIso: parsedSlip.dateIso ?? new Date().toISOString().slice(0, 10),
      category: "food",
      amountMinor: parsedSlip.totalMinor,
      currency: bill.currency,
      source: "slip_ocr",
      notes: "Imported from receipt",
    };
    setExpenses((prev) => [record, ...prev]);
    setShowImportModal(false);
    setActiveView("expenses");
    showToast(`Saved ${fmt(record.amountMinor)} to Expenses`);
  }

  // --- Bill Editing Actions ---
  function handleAddParticipant(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newParticipantName.trim();
    if (!trimmed) return;
    const next: Participant = { id: makeId("p"), name: trimmed };
    updateActiveBill((prev) => ({
      ...prev,
      participants: [...prev.participants, next],
    }));
    setNewParticipantName("");
  }

  function handleRemoveParticipant(id: string) {
    updateActiveBill((prev) => ({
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
    updateActiveBill((prev) => ({
      ...prev,
      payments: [{ participantId, paidMinor: splitSummary.grandTotalMinor }],
    }));
  }

  function handleUpdatePayment(participantId: string, rawAmount: string) {
    const minor = parseMoneyToMinor(rawAmount) ?? 0;
    updateActiveBill((prev) => {
      const others = prev.payments.filter(
        (p) => p.participantId !== participantId,
      );
      if (minor <= 0) return { ...prev, payments: others };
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
    updateActiveBill((prev) => ({ ...prev, items: [...prev.items, item] }));
    setNewItemName("");
    setNewItemPrice("");
  }

  function handleUpdateItemPrice(itemId: string, rawPrice: string) {
    const minor = parseMoneyToMinor(rawPrice);
    if (minor === null || minor < 0) return;
    updateActiveBill((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId ? { ...item, amountMinor: minor } : item,
      ),
    }));
  }

  function handleRemoveItem(id: string) {
    updateActiveBill((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }));
  }

  function toggleItemAssignee(itemId: string, participantId: string) {
    updateActiveBill((prev) => ({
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
      showToast("Summary copied — ready to paste in chat");
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      showToast("Clipboard unavailable — copy from the preview box below.");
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
    showToast(`Logged ${participantName}'s share (${fmt(amountMinor)})`);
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
    showToast(`Added "${merchant}" to Expenses`);
  }

  // Donut Chart geometry (immutable reduce for React Compiler compliance)
  const donutSegments = useMemo(() => {
    const circumference = 2 * Math.PI * 54;
    return categoryTotals.reduce<{
      offset: number;
      segments: Array<
        (typeof categoryTotals)[number] & {
          stroke: string;
          dashArray: string;
          dashOffset: number;
        }
      >;
    }>(
      (acc, cat) => {
        const length = (cat.percentage / 100) * circumference;
        return {
          offset: acc.offset + length,
          segments: [
            ...acc.segments,
            {
              ...cat,
              stroke: CATEGORY_META[cat.category].stroke,
              dashArray: `${length} ${circumference - length}`,
              dashOffset: -acc.offset,
            },
          ],
        };
      },
      { offset: 0, segments: [] },
    ).segments;
  }, [categoryTotals]);

  return (
    <div className="flex min-h-screen bg-[#F5F7FA] text-slate-900">
      {/* DESKTOP APP SIDEBAR */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200/90 bg-white lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
            <Receipt className="h-4.5 w-4.5" />
          </div>
          <div>
            <p className="text-base font-bold tracking-tight text-slate-900">
              SlipSplit
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              Smart Bill Workspace
            </p>
          </div>
        </div>

        <div className="px-4 pb-3">
          <button
            type="button"
            onClick={handleCreateNewBill}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            New Bill
          </button>
        </div>

        <nav aria-label="Sidebar navigation" className="space-y-1 px-3 py-2">
          <button
            type="button"
            onClick={() => setActiveView("splitter")}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold transition ${
              activeView === "splitter"
                ? "bg-teal-50 text-teal-800"
                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Wallet className="h-4 w-4" />
              Active Bill
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("bills")}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold transition ${
              activeView === "bills"
                ? "bg-teal-50 text-teal-800"
                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <FolderOpen className="h-4 w-4" />
              Saved Bills
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
              {savedBills.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("expenses")}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold transition ${
              activeView === "expenses"
                ? "bg-teal-50 text-teal-800"
                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <PieChart className="h-4 w-4" />
              Expenses
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
              {expenses.length}
            </span>
          </button>
        </nav>

        {/* Recent Bills Quick Switcher */}
        <div className="mt-4 flex-1 overflow-y-auto px-4">
          <p className="px-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Recent Bills
          </p>
          <div className="mt-2 space-y-1">
            {savedBills.slice(0, 6).map((b) => {
              const isCurrent = b.id === bill.id && activeView === "splitter";
              const bSum = calculateSplit(b);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setActiveBillId(b.id);
                    setActiveView("splitter");
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition ${
                    isCurrent
                      ? "bg-slate-100 text-slate-900"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">{b.title}</p>
                    <p className="text-[11px] text-slate-400">
                      {b.participants.length} people • {b.dateIso}
                    </p>
                  </div>
                  <span className="tabular-nums ml-2 shrink-0 text-xs font-bold text-slate-700">
                    {fmt(bSum.grandTotalMinor, b.currency)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mini Monthly Budget Meter */}
        <div className="m-4 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600">Monthly Budget</span>
            <span className="tabular-nums font-bold text-slate-800">
              {budgetStatus.percentUsed}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full ${
                budgetStatus.level === "exceeded"
                  ? "bg-rose-500"
                  : budgetStatus.level === "warning"
                    ? "bg-amber-500"
                    : "bg-teal-600"
              }`}
              style={{ width: `${Math.min(100, budgetStatus.percentUsed)}%` }}
            />
          </div>
          <p className="tabular-nums mt-1.5 text-[11px] text-slate-500">
            {fmt(budgetStatus.spentMinor)} of {fmt(budgetStatus.budgetMinor)}
          </p>
        </div>
      </aside>

      {/* MAIN APP COLUMN */}
      <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-0">
        {/* Top Workspace Header Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white lg:hidden">
              <Receipt className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 sm:text-base">
                {activeView === "splitter"
                  ? bill.title || "Active Bill"
                  : activeView === "bills"
                    ? "Saved Group Bills"
                    : "Personal Expenses"}
              </h1>
              <p className="hidden text-xs text-slate-400 sm:block">
                {activeView === "splitter"
                  ? `${bill.participants.length} participants • ${bill.items.length} items • Auto-saved locally`
                  : activeView === "bills"
                    ? `${savedBills.length} saved bills in your workspace`
                    : `${expenses.length} recorded expenses • Exportable to CSV & JSON`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setImportTab("upload");
                setShowImportModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-800 sm:text-sm"
            >
              <Camera className="h-4 w-4" />
              <span>Scan / Import Slip</span>
            </button>

            <select
              aria-label="Currency"
              value={bill.currency}
              onChange={(e) =>
                updateActiveBill((prev) => ({
                  ...prev,
                  currency: e.target.value as CurrencyCode,
                }))
              }
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300 focus:border-teal-600 focus:outline-none"
            >
              <option value="THB">฿ THB</option>
              <option value="USD">$ USD</option>
              <option value="INR">₹ INR</option>
              <option value="EUR">€ EUR</option>
            </select>
          </div>
        </header>

        {/* WORKSPACE CONTENT */}
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
          {/* VIEW 1: ACTIVE BILL SPLITTER */}
          {activeView === "splitter" && (
            <div className="grid gap-6 xl:grid-cols-12">
              {/* Left Editor Column */}
              <div className="space-y-5 xl:col-span-7">
                {/* Bill Header & People Card */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      aria-label="Bill title"
                      value={bill.title}
                      onChange={(e) =>
                        updateActiveBill((prev) => ({
                          ...prev,
                          title: e.target.value,
                        }))
                      }
                      placeholder="Restaurant or outing name"
                      className="min-w-[200px] flex-1 rounded-xl border border-transparent bg-slate-50 px-3.5 py-2 text-base font-bold text-slate-900 transition hover:border-slate-200 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <input
                      type="date"
                      aria-label="Bill date"
                      value={bill.dateIso}
                      onChange={(e) =>
                        updateActiveBill((prev) => ({
                          ...prev,
                          dateIso: e.target.value,
                        }))
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  {/* People Chips */}
                  <div className="mt-5">
                    <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                      Participants ({bill.participants.length})
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {bill.participants.map((p, idx) => (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pr-2 pl-1.5 text-sm font-medium text-slate-800 shadow-2xs"
                        >
                          <span
                            className={`flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold ${
                              AVATAR_STYLES[idx % AVATAR_STYLES.length]
                            }`}
                          >
                            {getInitial(p.name)}
                          </span>
                          {p.name}
                          <button
                            type="button"
                            aria-label={`Remove ${p.name}`}
                            onClick={() => handleRemoveParticipant(p.id)}
                            className="ml-0.5 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}

                      <form
                        onSubmit={handleAddParticipant}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={newParticipantName}
                          onChange={(e) =>
                            setNewParticipantName(e.target.value)
                          }
                          placeholder="+ Add person"
                          className="w-32 rounded-full border border-dashed border-slate-300 bg-slate-50 px-3 py-1 text-sm text-slate-800 placeholder:text-slate-400 focus:w-40 focus:border-teal-600 focus:bg-white focus:outline-none"
                        />
                        {newParticipantName.trim() && (
                          <button
                            type="submit"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-teal-700 text-white hover:bg-teal-800"
                            aria-label="Add person"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </form>
                    </div>
                  </div>

                  {/* Who Paid Upfront */}
                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                        Who paid upfront?
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowMultiPayer((v) => !v)}
                        className="text-xs font-semibold text-teal-700 hover:underline"
                      >
                        {showMultiPayer
                          ? "Use single payer"
                          : "Multiple payers?"}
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
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {p.name} paid full bill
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
                              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                            >
                              <span className="text-sm font-medium text-slate-800">
                                {p.name}
                              </span>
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
                                className="tabular-nums w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-right text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>

                {/* Bill Items Card */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      Line Items
                    </h2>
                    <span className="text-xs text-slate-400">
                      Click price to edit • Tap names to assign
                    </span>
                  </div>

                  {bill.items.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
                      <p className="text-sm font-medium text-slate-600">
                        No items in this bill yet
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Add an item below or click &ldquo;Scan / Import
                        Slip&rdquo; in the top bar.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 divide-y divide-slate-100">
                      {bill.items.map((item) => (
                        <div key={item.id} className="py-3 first:pt-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {item.name}
                            </span>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                aria-label={`Price for ${item.name}`}
                                defaultValue={(item.amountMinor / 100).toFixed(
                                  2,
                                )}
                                key={`${item.id}-${item.amountMinor}`}
                                onBlur={(e) =>
                                  handleUpdateItemPrice(item.id, e.target.value)
                                }
                                className="tabular-nums w-24 rounded-lg border border-transparent bg-slate-50 px-2 py-1 text-right text-sm font-bold text-slate-900 hover:border-slate-200 focus:border-teal-600 focus:bg-white focus:outline-none"
                              />
                              <button
                                type="button"
                                aria-label={`Remove ${item.name}`}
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
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() =>
                                    toggleItemAssignee(item.id, p.id)
                                  }
                                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                                    selected
                                      ? `${AVATAR_STYLES[idx % AVATAR_STYLES.length]} ring-1 ring-slate-900/10`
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
                                ? "• Shared equally"
                                : `• Split by ${item.assignedTo.length}`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add Item Row */}
                  <form
                    onSubmit={handleAddItem}
                    className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4"
                  >
                    <input
                      type="text"
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      placeholder="Add item (e.g., Pad Thai, Latte)"
                      className="min-w-[160px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={newItemPrice}
                      onChange={(e) => setNewItemPrice(e.target.value)}
                      placeholder="Price"
                      className="tabular-nums w-28 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-right text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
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
                          updateActiveBill((prev) => ({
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
                          updateActiveBill((prev) => ({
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
                          updateActiveBill((prev) => ({
                            ...prev,
                            tax: {
                              ...prev.tax,
                              vatCompoundedOnServiceCharge: e.target.checked,
                            },
                          }))
                        }
                        className="h-4 w-4 rounded accent-teal-700"
                      />
                      Compound VAT on SC
                    </label>
                  </div>
                </section>
              </div>

              {/* Right Digital Receipt Panel */}
              <div className="xl:col-span-5">
                <section className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                        Grand Total
                      </p>
                      <p className="tabular-nums mt-0.5 text-3xl font-bold tracking-tight text-slate-900">
                        {fmt(splitSummary.grandTotalMinor)}
                      </p>
                    </div>
                    {splitSummary.transfers.length > 0 && (
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          settledCount === splitSummary.transfers.length
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {settledCount}/{splitSummary.transfers.length} settled
                      </span>
                    )}
                  </div>

                  {/* Subtotal / Tax Breakdown */}
                  <dl className="mt-4 space-y-1.5 border-y border-dashed border-slate-200 py-3 text-xs text-slate-600">
                    <div className="flex justify-between">
                      <dt>Subtotal</dt>
                      <dd className="tabular-nums font-medium text-slate-800">
                        {fmt(splitSummary.subtotalMinor)}
                      </dd>
                    </div>
                    {splitSummary.serviceChargeMinor > 0 && (
                      <div className="flex justify-between">
                        <dt>
                          Service Charge ({bill.tax.serviceChargePercent}%)
                        </dt>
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

                  {/* Interactive Settlement Transfers (Click to Mark Paid) */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                        Settlement Transfers
                      </h3>
                      {splitSummary.transfers.length > 0 && (
                        <span className="text-[11px] text-slate-400">
                          Tap to mark paid
                        </span>
                      )}
                    </div>

                    {splitSummary.transfers.length === 0 ? (
                      <div className="mt-2 rounded-xl bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-800">
                        All settled! No transfers needed.
                      </div>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {splitSummary.transfers.map((t, idx) => {
                          const key = `${t.fromParticipantId}->${t.toParticipantId}`;
                          const isSettled = settledSet.has(key);
                          const fromIdx =
                            avatarIndexById.get(t.fromParticipantId) ?? 0;
                          const toIdx =
                            avatarIndexById.get(t.toParticipantId) ?? 1;
                          return (
                            <li key={`${key}-${idx}`}>
                              <button
                                type="button"
                                onClick={() =>
                                  toggleTransferSettled(
                                    t.fromParticipantId,
                                    t.toParticipantId,
                                  )
                                }
                                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                                  isSettled
                                    ? "border-emerald-200 bg-emerald-50/50 opacity-75"
                                    : "border-teal-100 bg-teal-50/50 hover:border-teal-300"
                                }`}
                              >
                                <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
                                  {isSettled ? (
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                                  ) : (
                                    <Circle className="h-4 w-4 shrink-0 text-slate-300" />
                                  )}
                                  <span
                                    className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold ${
                                      AVATAR_STYLES[
                                        fromIdx % AVATAR_STYLES.length
                                      ]
                                    }`}
                                  >
                                    {getInitial(t.fromName)}
                                  </span>
                                  <span className={isSettled ? "line-through" : ""}>
                                    {t.fromName}
                                  </span>
                                  <ArrowRight className="h-3.5 w-3.5 text-teal-600" />
                                  <span
                                    className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold ${
                                      AVATAR_STYLES[toIdx % AVATAR_STYLES.length]
                                    }`}
                                  >
                                    {getInitial(t.toName)}
                                  </span>
                                  <span className={isSettled ? "line-through" : ""}>
                                    {t.toName}
                                  </span>
                                </div>
                                <span
                                  className={`tabular-nums text-sm font-bold ${
                                    isSettled
                                      ? "text-emerald-700 line-through"
                                      : "text-teal-800"
                                  }`}
                                >
                                  {fmt(t.amountMinor)}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Per Person Breakdown */}
                  <div className="mt-5">
                    <h3 className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                      Per Person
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
                                Items {fmt(share.subtotalMinor)}
                                {share.serviceChargeMinor + share.vatMinor > 0
                                  ? ` + Tax ${fmt(share.serviceChargeMinor + share.vatMinor)}`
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
                              + Log expense
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Copy Summary Button */}
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="h-4 w-4" /> Summary Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" /> Copy Summary for Chat
                      </>
                    )}
                  </button>
                </section>
              </div>
            </div>
          )}

          {/* VIEW 2: SAVED BILLS MANAGER */}
          {activeView === "bills" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-slate-500">
                  All bills are automatically saved in your browser. Click any
                  bill to edit or track settlements.
                </p>
                <button
                  type="button"
                  onClick={handleCreateNewBill}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4" /> New Bill
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {savedBills.map((b) => {
                  const summary = calculateSplit(b);
                  const keys = new Set(b.settledTransferKeys ?? []);
                  const done = summary.transfers.filter((t) =>
                    keys.has(`${t.fromParticipantId}->${t.toParticipantId}`),
                  ).length;
                  const allSettled =
                    summary.transfers.length === 0 ||
                    done === summary.transfers.length;

                  return (
                    <div
                      key={b.id}
                      className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs transition hover:border-teal-300 hover:shadow-sm"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-slate-900">
                              {b.title}
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-400">
                              {b.dateIso} • {b.items.length} items
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              allSettled
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {allSettled
                              ? "Settled ✓"
                              : `${summary.transfers.length - done} pending`}
                          </span>
                        </div>

                        <p className="tabular-nums mt-4 text-2xl font-bold text-slate-900">
                          {fmt(summary.grandTotalMinor, b.currency)}
                        </p>

                        <div className="mt-3 flex -space-x-1.5">
                          {b.participants.map((p, idx) => (
                            <span
                              key={p.id}
                              title={p.name}
                              className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold ${
                                AVATAR_STYLES[idx % AVATAR_STYLES.length]
                              }`}
                            >
                              {getInitial(p.name)}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveBillId(b.id);
                            setActiveView("splitter");
                          }}
                          className="text-xs font-semibold text-teal-700 hover:underline"
                        >
                          Open Bill →
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${b.title}`}
                          onClick={() => handleDeleteBill(b.id)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VIEW 3: PERSONAL EXPENSE TRACKER WITH DONUT CHART */}
          {activeView === "expenses" && (
            <div className="space-y-6">
              {/* Top KPI Row */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                  <p className="text-xs font-semibold text-slate-400 uppercase">
                    Total Spent
                  </p>
                  <p className="tabular-nums mt-1.5 text-2xl font-bold text-slate-900">
                    {fmt(budgetStatus.spentMinor)}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Across {expenses.length} expense
                    {expenses.length === 1 ? "" : "s"}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 uppercase">
                      Monthly Budget
                    </p>
                    <label className="flex items-center gap-1 text-xs text-slate-400">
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
                      ? `${fmt(budgetStatus.remainingMinor)} left`
                      : `${fmt(-budgetStatus.remainingMinor)} over`}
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

                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                  <p className="text-xs font-semibold text-slate-400 uppercase">
                    Top Category
                  </p>
                  <p className="mt-1.5 text-xl font-bold text-slate-900">
                    {categoryTotals[0]
                      ? CATEGORY_META[categoryTotals[0].category].label
                      : "No data yet"}
                  </p>
                  <p className="tabular-nums mt-1 text-xs text-slate-500">
                    {categoryTotals[0]
                      ? `${fmt(categoryTotals[0].totalMinor)} (${categoryTotals[0].percentage}%)`
                      : "—"}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 xl:grid-cols-12">
                {/* Left: Donut Chart + Add Expense */}
                <div className="space-y-5 xl:col-span-5">
                  <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                    <h2 className="text-sm font-bold text-slate-900">
                      Spending Breakdown
                    </h2>
                    {categoryTotals.length === 0 ? (
                      <p className="mt-4 text-xs text-slate-400">
                        Add expenses to see your category chart.
                      </p>
                    ) : (
                      <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
                        <svg
                          viewBox="0 0 140 140"
                          className="h-36 w-36 shrink-0 -rotate-90"
                          aria-label="Spending by category chart"
                        >
                          <circle
                            cx="70"
                            cy="70"
                            r="54"
                            fill="none"
                            stroke="#f1f5f9"
                            strokeWidth="16"
                          />
                          {donutSegments.map((seg) => (
                            <circle
                              key={seg.category}
                              cx="70"
                              cy="70"
                              r="54"
                              fill="none"
                              stroke={seg.stroke}
                              strokeWidth="16"
                              strokeDasharray={seg.dashArray}
                              strokeDashoffset={seg.dashOffset}
                            />
                          ))}
                        </svg>

                        <div className="w-full space-y-2.5">
                          {categoryTotals.map((cat) => (
                            <div
                              key={cat.category}
                              className="flex items-center justify-between text-xs"
                            >
                              <span className="flex items-center gap-2 font-medium text-slate-700">
                                <span
                                  className={`h-2.5 w-2.5 rounded-full ${
                                    CATEGORY_META[cat.category].dot
                                  }`}
                                />
                                {CATEGORY_META[cat.category].label}
                              </span>
                              <span className="tabular-nums font-semibold text-slate-900">
                                {cat.percentage}% • {fmt(cat.totalMinor)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>

                  <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                    <h2 className="text-sm font-bold text-slate-900">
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
                        placeholder="Merchant or description (e.g., Coffee, Train)"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={manualAmount}
                          onChange={(e) => setManualAmount(e.target.value)}
                          placeholder="Amount"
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
                              {CATEGORY_META[c.value].label}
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
                          <Plus className="h-4 w-4" /> Save
                        </button>
                      </div>
                    </form>
                  </section>
                </div>

                {/* Right: Searchable History & Export */}
                <div className="xl:col-span-7">
                  <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-sm font-bold text-slate-900">
                        Transaction History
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
                          <FileSpreadsheet className="h-3.5 w-3.5" /> CSV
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

                    {/* Search Bar */}
                    <div className="relative mt-4">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={expenseSearch}
                        onChange={(e) => setExpenseSearch(e.target.value)}
                        placeholder="Search merchants or notes..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </div>

                    {/* Category Filter Pills */}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCategoryFilter("all")}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                          categoryFilter === "all"
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        All ({expenses.length})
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
                          {CATEGORY_META[c.value].label}
                        </button>
                      ))}
                    </div>

                    <div className="mt-4 divide-y divide-slate-100">
                      {filteredExpenses.length === 0 ? (
                        <p className="py-10 text-center text-sm text-slate-400">
                          No matching expenses found.
                        </p>
                      ) : (
                        filteredExpenses.map((exp) => {
                          const meta = CATEGORY_META[exp.category];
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
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}
                                  >
                                    {meta.label}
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
                                  aria-label={`Delete ${exp.merchant}`}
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

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 py-2 backdrop-blur lg:hidden"
      >
        <button
          type="button"
          onClick={() => setActiveView("splitter")}
          className={`flex flex-col items-center gap-0.5 px-4 py-1 text-[11px] font-semibold ${
            activeView === "splitter" ? "text-teal-700" : "text-slate-500"
          }`}
        >
          <Wallet className="h-5 w-5" />
          Active Bill
        </button>
        <button
          type="button"
          onClick={() => setActiveView("bills")}
          className={`flex flex-col items-center gap-0.5 px-4 py-1 text-[11px] font-semibold ${
            activeView === "bills" ? "text-teal-700" : "text-slate-500"
          }`}
        >
          <FolderOpen className="h-5 w-5" />
          Saved ({savedBills.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveView("expenses")}
          className={`flex flex-col items-center gap-0.5 px-4 py-1 text-[11px] font-semibold ${
            activeView === "expenses" ? "text-teal-700" : "text-slate-500"
          }`}
        >
          <PieChart className="h-5 w-5" />
          Expenses
        </button>
      </nav>

      {/* SCAN / IMPORT SLIP MODAL */}
      {showImportModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Scan or import receipt"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Scan or Import Receipt
                </h2>
                <p className="text-xs text-slate-500">
                  100% private client-side OCR (English &amp; Thai)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="mt-4 flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setImportTab("upload")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                  importTab === "upload"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <UploadCloud className="h-3.5 w-3.5" /> Upload Image
              </button>
              <button
                type="button"
                onClick={() => setImportTab("paste")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                  importTab === "paste"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <ClipboardPaste className="h-3.5 w-3.5" /> Paste Text
              </button>
              <button
                type="button"
                onClick={() => setImportTab("samples")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                  importTab === "samples"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" /> Sample Slips
              </button>
            </div>

            {/* Modal Body */}
            <div className="mt-4">
              {importTab === "upload" && (
                <div>
                  <label
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={handleFileDrop}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
                      isDraggingFile
                        ? "border-teal-600 bg-teal-50/70"
                        : "border-slate-200 bg-slate-50/70 hover:border-teal-400 hover:bg-teal-50/30"
                    }`}
                  >
                    <UploadCloud className="h-9 w-9 text-teal-700" />
                    <p className="mt-3 text-sm font-semibold text-slate-800">
                      Drop receipt or bank slip image here
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      PNG, JPG, or WEBP • Runs locally in your browser
                    </p>
                    <span className="mt-4 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">
                      Choose Image
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />
                  </label>

                  {ocrStatus && (
                    <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">
                      <div className="flex justify-between font-semibold">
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
                </div>
              )}

              {importTab === "paste" && (
                <div className="space-y-3">
                  <textarea
                    aria-label="Raw slip or receipt text"
                    rows={6}
                    value={rawSlipText}
                    onChange={(e) => setRawSlipText(e.target.value)}
                    placeholder="Paste receipt or bank transfer slip text here..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                  <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                    <span className="font-semibold text-slate-900">
                      {parsedSlip.merchant}
                    </span>
                    {parsedSlip.dateIso && <span> • {parsedSlip.dateIso}</span>}
                    <span>
                      {" "}
                      • {parsedSlip.items.length} item(s) • Total{" "}
                      <strong className="tabular-nums text-teal-700">
                        {parsedSlip.totalMinor !== null
                          ? fmt(parsedSlip.totalMinor)
                          : "—"}
                      </strong>
                    </span>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={parsedSlip.totalMinor === null}
                      onClick={saveParsedSlipToExpenses}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Save as Expense
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTextToBill(rawSlipText)}
                      className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      Load into Bill Splitter
                    </button>
                  </div>
                </div>
              )}

              {importTab === "samples" && (
                <div className="space-y-2.5">
                  {SAMPLE_SLIPS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        setRawSlipText(sample.rawText);
                        applyTextToBill(sample.rawText);
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-teal-400 hover:bg-teal-50/40"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {sample.label}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {sample.description}
                        </p>
                      </div>
                      <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700">
                        Load →
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed right-4 bottom-20 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg lg:bottom-5"
        >
          <Check className="h-4 w-4 text-teal-400" />
          {toastMessage}
        </div>
      )}
    </div>
  );
}
