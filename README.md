# SlipSplit — Slip & Bill Splitter + Expense Tracker

> Built for the **GeeksforGeeks × OpenAI — Build with Codex** 1-Month Build Challenge, spanning all 8 lifecycle stages from *Understand* to *Automate*.

- **Live App URL:** https://slipsplit-x.vercel.app/ (Mirror: https://slipsplit.rung81shop-854.workers.dev)
- **Public GitHub Repo:** https://github.com/Techfrontiers/slipsplit
- **Codex Evidence Pack:** [`docs/evidence/EVIDENCE_PACK.md`](https://github.com/Techfrontiers/slipsplit/blob/main/docs/evidence/EVIDENCE_PACK.md)

## Why SlipSplit?
Splitting group restaurant bills (with mixed shared/individual dishes, 10% Service Charge, 7% VAT, and multiple payers) and logging daily bank transfer slips into an expense tracker is tedious and error-prone. **SlipSplit** turns receipt/slip text or images into exact satang-accurate splits, minimum-transfer settlements, and exportable personal expense logs — 100% client-side with zero login friction.

## Tech Stack
- **Framework:** Next.js (App Router) + React + TypeScript + Tailwind CSS
- **OCR / Parsing:** Client-side `tesseract.js` + deterministic Thai/English slip parser
- **Persistence:** LocalStorage / IndexedDB + CSV & JSON export
- **Quality & Automation:** Vitest, Playwright, GitHub Actions CI + scheduled workflows

## Getting Started
```bash
npm install
npm run dev
```

## Verification Commands
```bash
npm run lint        # ESLint
npm run typecheck   # TypeScript strict check
npm test            # Vitest unit tests
npm run build       # Production build
```

## Challenge Artifacts
- Repository guidance for Codex: [`AGENTS.md`](./AGENTS.md)
- Product spec & architecture (Stages 1–2): [`docs/spec.md`](./docs/spec.md)
- 8-Stage Codex Evidence Pack: [`docs/evidence/EVIDENCE_PACK.md`](./docs/evidence/EVIDENCE_PACK.md)
