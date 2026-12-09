# Codex Evidence Pack — SlipSplit
**Challenge:** GeeksforGeeks × OpenAI — Build with Codex (1-Month Build Challenge)  
**Workshop Date:** 2026-12-07 | **Target Submission:** 2027-01-05 | **Deadline:** 2027-01-07  
**Repository:** *(add public GitHub URL once pushed)*  
**Live URL:** *(add Vercel URL once deployed)*  

---

## 1. Eight-Stage Lifecycle Coverage Matrix

| # | Lifecycle Stage | Status | Key Artifacts / Commits | Model & Reasoning Effort |
| :-: | :--- | :---: | :--- | :--- |
| 1 | **Understand** | ✅ Done | `docs/spec.md` (problem analysis, Thai/EN slip edge cases, tax/rounding rules) | High (problem framing & edge-case discovery) |
| 2 | **Plan / Design** | ✅ Done | `docs/spec.md`, `AGENTS.md`, `src/lib/types.ts` | High (architecture, integer-satang schema) |
| 3 | **Setup / Scaffold** | ✅ Done | Next.js + TS + Tailwind + Vitest config + initial CI/evidence structure | Low (standard scaffolding) |
| 4 | **Build / Implement** | ✅ Done | `src/lib/splitter/engine.ts` (`719207e`), `src/lib/parser/` (`ed80fda`), `src/lib/storage/` (`df53088`), `SlipSplitWorkspace.tsx` (`f337ce1`) | Low (UI) / Medium (state) / High (algorithms) |
| 5 | **Test** | ⬜ Pending | Vitest unit test suite (25+ cases) + Playwright E2E tests | Medium (edge-case test generation) |
| 6 | **Debug & Fix** | ⬜ Pending | Real slip/OCR failure logs, root-cause fixes & regression tests | High (root-cause analysis) |
| 7 | **Review & Refactor** | ⬜ Pending | Code review checklist, accessibility/mobile UX & pure-function cleanup | Medium (structured review & refactor) |
| 8 | **Deploy & Automate** | ⬜ Pending | Vercel Live URL, `.github/workflows/ci.yml`, `.github/workflows/automate.yml` | Medium (CI/CD & scheduled automation) |

---

## 2. Model & Reasoning-Effort Discipline Log

> Record each meaningful Codex session below to demonstrate intentional model & reasoning-effort selection.

| Date | Stage | Task Summary | Effort Level | Why This Level? | Verification | Commit SHA |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| 2026-12-09 | 1–2. Understand & Plan | Defined problem scope, Thai/EN receipt edge cases, integer-satang data model, and `AGENTS.md` | **High** | Early schema and currency-math invariants prevent costly rewrites later | Reviewed spec & TS types | `932b81f` |
| 2026-12-09 | 3. Setup / Scaffold | Scaffolded Next.js App Router, Tailwind CSS, Vitest config, and smoke test | **Low** | Standard framework boilerplate requires minimal reasoning | `lint`, `typecheck`, `test`, `build` | `211d1cf` |
| 2026-12-09 | 4. Build (Core Engine) | Implemented integer-satang Bill Splitter (`allocateByWeights`, compounded SC+VAT, `simplifyDebts`, `formatChatSummary`) + 12 unit tests | **High** | Financial rounding invariants and multi-payer debt simplification require exact mathematical reasoning | `lint`, `typecheck`, `test` (13/13), `build` | `719207e` |
| 2026-12-09 | 4 & 6. Build + Debug (Slip Parser & OCR) | Built Thai/EN slip parser (B.E. year conversion, payee extraction, line items), `tesseract.js` lazy OCR client, 3 sample slips + 7 unit tests. Caught & fixed 3 real regex bugs (timestamps parsed as prices, `To` matching `Total`, `fee` matching `Coffee`) | **High** | Multilingual receipt heuristics and regex boundary debugging need careful edge-case verification | `lint`, `typecheck`, `test` (20/20), `build` | `ed80fda` |
| 2026-12-09 | 4. Build (Storage & Export) | Added LocalStorage persistence, RFC-4180 CSV/JSON export, category aggregation, budget threshold evaluator + 4 unit tests | **Medium** | Deterministic CSV escaping and analytics helpers benefit from moderate reasoning | `lint`, `typecheck`, `test` (24/24), `build` | `df53088` |
| 2026-12-09 | 4. Build (Interactive UI) | Built `SlipSplitWorkspace` (OCR intake, sample slips, live bill editor, minimal transfers, chat copy, expense tracker) and refactored `localStorage` sync to React 19 `useSyncExternalStore` after ESLint caught `set-state-in-effect` | **Medium** | Interactive state composition and React 19 external-store compliance | `lint`, `typecheck`, `test` (24/24), `build` | `f337ce1` |

---

## 3. Detailed Stage Notes
Create individual markdown logs under `docs/evidence/stage-logs/` for deeper prompt transcripts, bug post-mortems, and benchmark outputs as each stage completes.
