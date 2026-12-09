# SlipSplit — Product Specification & Architecture Plan
**Lifecycle Stages Covered:** Stage 1 (Understand) & Stage 2 (Plan / Design)  
**Date:** 2026-12-09  

---

## 1. Stage 1 — Understand (Problem & Constraints)

### The Annoying Problem
After group meals, shared trips, or everyday PromptPay/bank transfers:
1. People accumulate dozens of bank transfer slips and restaurant receipt photos in their gallery and never log them into a budget tracker.
2. Splitting a restaurant bill with mixed shared/individual items, **10% Service Charge**, and **7% VAT** leads to manual calculator mistakes and rounding mismatches.
3. When multiple people pay for different things on the same outing, settling up turns into a confusing web of transfers instead of the minimum number of payments.

### Key Edge Cases Identified
- **Floating-Point Rounding Drift:** e.g. `100.00 / 3 = 33.3333...` — sum of shares must still equal `100.00` (e.g., `33.34, 33.33, 33.33`).
- **Compounded Restaurant Taxes (Thailand standard):**
  - Common order: `Subtotal → +Service Charge (10%) → +VAT (7%) on (Subtotal + Service Charge)`.
  - Also support simple mode: `VAT only` or `Tax-inclusive (0% extra)`.
- **Multi-Payer Settlement:** Alice paid 1,200 THB (dinner), Bob paid 300 THB (taxi), Carol paid 0 THB → minimize total transfer count.
- **Noisy OCR Output:** Bank slips and thermal receipts have misaligned columns, Thai/English mixed text, commas vs periods (`1,250.00`), and currency prefixes (`฿`, `THB`, `บาท`).
- **Reviewer / First-Time User Friction:** Judges evaluating the Live URL should not need to upload a personal bank slip or register an account to verify every feature.

---

## 2. Stage 2 — Plan & Architecture Design

### Core Modules (`src/lib/`)
1. `src/lib/types.ts` — Canonical TypeScript interfaces (all amounts in integer satang/cents).
2. `src/lib/splitter/engine.ts` — Pure functions for:
   - Equal split & itemized split
   - Proportional Service Charge & VAT allocation
   - Deterministic largest-remainder rounding so `sum(shares) === grandTotal`
   - Minimum-transfer debt simplification (`simplifyDebts`)
   - Chat-ready summary formatter (LINE / WhatsApp / Messenger friendly)
3. `src/lib/parser/slipParser.ts` — Pure text parser normalizing Thai/English receipt and bank slip text into merchant, date, line items, subtotal, tax, and total, plus confidence metadata.
4. `src/lib/parser/ocrClient.ts` — Browser-side `tesseract.js` wrapper (loaded lazily) with progress callback.
5. `src/lib/storage/expenseStore.ts` — LocalStorage persistence, category budgets, sample dataset loader, and RFC-4180 CSV / JSON export.

### User Flows (MVP)
1. **Quick Split Flow:** Load sample receipt OR upload slip image OR paste text → review parsed items → assign participants → toggle SC 10% / VAT 7% → view exact per-person totals & minimal transfers → copy summary message.
2. **Expense Tracker Flow:** Save any parsed slip or your share of a split bill into Personal Expenses → categorize → view weekly/monthly totals & budget bar → export CSV/JSON.

### Non-Goals (Out of Scope for 1-Month Solo MVP)
- Multi-user real-time cloud sync / user authentication
- Direct banking API integration
- Paid third-party OCR APIs (keeps the Live URL 100% free and reliable)
