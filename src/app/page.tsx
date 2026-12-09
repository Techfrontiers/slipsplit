import { Receipt, Calculator, PieChart, Sparkles } from "lucide-react";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-5xl px-6 py-16">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <Sparkles className="h-3.5 w-3.5" />
          Build with Codex — Phase 1 Foundation Ready
        </div>

        <h1 className="mt-6 text-4xl font-bold tracking-tight text-white sm:text-5xl">
          SlipSplit
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-slate-300">
          Parse payment slips &amp; receipts, split group bills with exact
          satang precision (10% Service Charge + 7% VAT + minimum transfers),
          and track personal expenses — zero login required.
        </p>

        <section className="mt-12 grid gap-6 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
            <Receipt className="h-6 w-6 text-emerald-400" />
            <h2 className="mt-4 text-lg font-semibold text-white">
              Slip &amp; Receipt Intake
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Upload slip images with client-side OCR or paste receipt text to
              extract merchants, items, and totals automatically.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
            <Calculator className="h-6 w-6 text-sky-400" />
            <h2 className="mt-4 text-lg font-semibold text-white">
              Exact Bill Splitter
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Split equally or by item, compound Service Charge &amp; VAT
              accurately, and minimize bank transfers across multiple payers.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
            <PieChart className="h-6 w-6 text-violet-400" />
            <h2 className="mt-4 text-lg font-semibold text-white">
              Expense Tracker
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Save your share directly to local expense history with category
              budgets and one-click CSV/JSON export.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
