# AGENTS.md — Repository Guidance for SlipSplit

This file defines persistent engineering standards, architecture boundaries, verification commands, and Codex workflow discipline for **SlipSplit** (built for the GeeksforGeeks × OpenAI *Build with Codex* 1-Month Build Challenge).

## 1. Project Overview
**SlipSplit** is a zero-friction web application for parsing payment slips/receipts, splitting group bills accurately (including VAT, Service Charge, and minimum-transfer debt simplification), and tracking personal expenses with client-side persistence and CSV/JSON export.

## 2. Tech Stack & Architecture Boundaries
- **Framework:** Next.js (App Router) + React + TypeScript + Tailwind CSS
- **OCR / Parsing:** Client-side `tesseract.js` + deterministic parser in `src/lib/parser/`
- **Storage:** Client-side LocalStorage / IndexedDB (`src/lib/storage/`) with JSON/CSV export and one-click sample demo data
- **Testing:** Vitest (`src/__tests__/`) for unit tests; Playwright (`e2e/`) for end-to-end tests
- **Strict Separation of Concerns:**
  - All financial calculations, debt simplification, and slip parsing **MUST** live as pure, side-effect-free TypeScript modules under `src/lib/`.
  - React components under `src/components/` and `src/app/` **MUST NOT** implement ad-hoc currency arithmetic or parsing regexes.

## 3. Non-Negotiable Engineering Rules
1. **Exact Currency Math (Satang / Cents):**
   - Represent monetary calculations internally in **integer minor units** (1 THB = 100 satang) to avoid IEEE-754 floating-point drift.
   - Any indivisible remainder (e.g., splitting 100.00 THB among 3 people) must be distributed deterministically so that the sum of participant shares **always equals** the exact bill total.
2. **Zero-Friction Live Demo:**
   - Core features must work immediately on the deployed Live URL with **no login wall** and **no mandatory paid API key**.
   - Provide realistic built-in sample receipts/slips so any reviewer can test the full workflow in under 10 seconds.
3. **Test-Backed Changes:**
   - Every bug fix in `src/lib/parser/` or `src/lib/splitter/` must include a regression test in `src/__tests__/`.
4. **Clean, Atomic Commits:**
   - Use Conventional Commits (`feat:`, `fix:`, `test:`, `refactor:`, `docs:`, `chore:`, `ci:`) tied to the active lifecycle stage.

## 4. Verification Commands
Run these before committing or opening a PR:
```bash
npm run lint        # ESLint checks
npm run typecheck   # TypeScript strict check (tsc --noEmit)
npm test            # Vitest unit tests (single run)
npm run build       # Production Next.js build verification
```

## 5. Model & Reasoning-Effort Discipline
Choose the smallest model / lowest reasoning effort that reliably solves the task, and log decisions in `docs/evidence/EVIDENCE_PACK.md`:
- **Low Effort:** Scaffolding, Tailwind styling tweaks, copy updates, boilerplate components, simple CSV formatting.
- **Medium Effort:** Interactive React state, LocalStorage persistence, standard unit/E2E tests, code review & refactoring, CI workflows.
- **High Effort:** Architecture & schema design, Thai/English OCR slip parsing heuristics, proportional VAT/Service Charge + remainder allocation, minimum-transfer debt simplification, and root-cause debugging.

## 6. Evidence Pack Requirement
After completing a milestone in any of the 8 lifecycle stages (*Understand → Plan → Setup → Build → Test → Debug → Review → Deploy & Automate*), append a concise entry to `docs/evidence/EVIDENCE_PACK.md` recording:
- Stage name & date
- Task goal
- Model & reasoning effort used (and why)
- Verification result & Git commit SHA
