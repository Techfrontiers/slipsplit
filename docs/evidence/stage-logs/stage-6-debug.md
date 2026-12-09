# Stage 6 — Debug & Fix Post-Mortem Log

This log documents real defects discovered during unit testing, ESLint verification, and edge-case validation, along with root-cause analysis and regression tests added to prevent recurrence.

---

## Bug #1: Timestamps (`19:45`, `12:18`) Parsed as Line-Item Prices
- **Symptom:** On receipts containing `"Date: 09/12/2569 19:45"` and `"9 ธ.ค. 69 12:18 น."`, the slip parser extracted synthetic line items (`"Date: 09/12/2569 19"` = `฿45.00`, `"9 ธ.ค. 69 12"` = `฿18.00`).
- **Root Cause:** `extractLastMoneyInLine` matched bare 2-digit numbers (`45`, `18`) after a colon in timestamps because date/time lines were not filtered before line-item extraction.
- **Fix:** Skip any line where `extractDateIso(line) !== null` or `/\b\d{1,2}:\d{2}\b/.test(line)` during item extraction in `src/lib/parser/slipParser.ts`.
- **Regression Test:** `src/__tests__/regression.test.ts` → *"never parses timestamps (HH:MM) as line item prices"*.

## Bug #2: `"Total THB 290.00"` Misread as Payee `"tal THB 290.00"`
- **Symptom:** On English receipts without an explicit `"To:"` line, `extractMerchant` returned `"tal THB 290.00"`.
- **Root Cause:** `PAYEE_LINE_REGEX` allowed an optional separator (`\s*[:\-]?\s*`), so `^to` matched the prefix of `"Total"`.
- **Fix:** Require an explicit delimiter (`(?:\s*[:\-]\s*|\s+)`) after payee keywords and skip lines matching `SUMMARY_OR_META_REGEX`.
- **Regression Test:** `src/__tests__/regression.test.ts` → *"never misreads 'Total' as a 'To' payee header"*.

## Bug #3: `"Roast & Co. Coffee"` Skipped by `"fee"` Keyword
- **Symptom:** Merchant header `"Roast & Co. Coffee"` was ignored and replaced by the date line.
- **Root Cause:** `SUMMARY_OR_META_REGEX` lacked word boundaries (`\b`) around English tokens, causing `fee` to match inside `"Coffee"`.
- **Fix:** Added `\b` word boundaries around all English summary/meta tokens and explicitly skipped date lines in `extractMerchant`.
- **Regression Test:** `src/__tests__/regression.test.ts` → *"never skips merchant names containing 'fee' (e.g. Coffee, Toffee)"*.

## Bug #4: React 19 `react-hooks/set-state-in-effect` Violation on `localStorage` Hydration
- **Symptom:** ESLint flagged synchronous `setExpenses(...)` inside `useEffect` in `SlipSplitWorkspace.tsx`.
- **Root Cause:** Hydrating browser `localStorage` via `useEffect` + `setState` triggers cascading renders under React 19 strict rules.
- **Fix:** Refactored `localStorage` synchronization to React 19's `useSyncExternalStore` with a custom storage event, eliminating cascading renders and hydration mismatches while enabling cross-tab sync.
