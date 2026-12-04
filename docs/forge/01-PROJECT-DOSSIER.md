# 01 — Project Dossier: Safeguard HR & Payroll System

**Part of the PROJECT FORGE engineering-intelligence recovery.** See `docs/forge/00-INDEX.md` for how this document relates to the other nine.

**Evidence basis:** direct inspection of this repository (`/home/user/Safeguard-management-system`, branch `claude/perf-batch-a-employees`, full unshallowed history from the 2026-06-16 initial commit) — `package.json`, `src/pages/Login.tsx`, `src/utils/permissions.ts`, `supabase/migrations/`, and the existing top-level audit documents (`AUDIT_REPORT.md`, `SECURITY_REVIEW.md`, `TEST_PLAN.md`, `DATA_INTEGRITY_REVIEW.md`, `PERFORMANCE_REPORT.md`, `STAGING_VALIDATION_PLAN.md`, `OCTOBER_PAYROLL_HOTFIX_REPORT.md`). Every claim below is tagged **[CONFIRMED]** (cites a specific file/line) or **[INFERRED]** (a reasonable reading of the evidence, not a documented fact). No prior ChatGPT/Grok conversation content was available to this pass — see `10-EVIDENCE-AND-LIMITATIONS.md`.

---

## Executive Summary

Safeguard is a multi-tenant, web-based HR, payroll, attendance and financial-operations platform built specifically for **security guarding companies** — organizations that employ large numbers of security guards across many client sites ("workstations") and must track attendance via biometric terminals, run payroll with guard-industry-specific deductions (uniforms, terminal dues), and manage recruitment, payments and compliance at scale. **[CONFIRMED]** — package name `safeguard-hr-payroll-system` (`package.json:2`); branding "Safeguard Security Services Ltd." / "HR & Payroll Management System" (`src/pages/Login.tsx:214,218-219`); currency formatting and bank options are Malawian (`formatKwacha`, National Bank of Malawi / Standard Bank / NBS Bank / Centenary Bank / FDH Bank / First Capital Bank / Airtel Money / TNM Mpamba in `src/pages/Employees.tsx`, `src/pages/Payments.tsx`).

It began as a conventional HR & Payroll system and grew, feature by feature, into a far broader operations platform covering recruitment, biometric attendance automation (HikCentral/Hikvision fingerprint terminals), roster/shift scheduling, salary advances, "terminal dues" (a guard-industry billing concept distinct from payroll), reporting, and multi-level audit/compliance tooling. **[INFERRED]** from the gap between the product's own marketing copy ("HR & Payroll Management System", `Login.tsx:218`) and its actual current feature surface (54 distinct page modules under `src/pages/`, confirmed **[CONFIRMED]** by `ls src/pages | wc -l` = 54).

---

## What Is Safeguard

Safeguard is a single-page web application (React + TypeScript + Vite, see `02-SYSTEM-ARCHITECTURE.md`) backed by Supabase (Postgres + Auth + Storage + Edge Functions), deployed on Vercel. It is used by one specific company today — **[CONFIRMED]** the login page is branded "Safeguard Security Services Ltd." (`Login.tsx:214,331`, footer copyright "© 2025 Safeguard Security Services Ltd. · v2.1.0") — but the underlying schema and application logic are **multi-tenant**: every core table carries a `tenant_id` and the earliest schema migrations are explicitly titled around tenant isolation (`supabase/migrations/20240619000000_tenant_isolation.sql`, `20240619000001_create_tenants.sql`). **[CONFIRMED]** by file presence and naming; **[INFERRED]** that multi-tenancy is a deliberate design choice to support more than one client company, not just defensive data-modeling for a single customer.

Note: these two migration files carry 2024 timestamps in their filenames even though this repository's actual `git log` starts on 2026-06-16 (`Initial commit: Safeguard HR & Payroll System`). **[INFERRED]** this schema was seeded from a pre-existing multi-tenant SaaS starter template/kit and then customized for Safeguard's specific business, rather than the tenant/isolation work having literally happened two years before the project's own first commit.

## Why It Was Created / Business Problems Addressed

**[INFERRED]**, from the shape of the feature set and the problems each module solves, since no founding brief or requirements document was found in the repository:

- **Attendance verification at scale, without trusting paper timesheets.** Security guards work shifts at client sites (workstations), often overnight, across multiple companies/regions. Manual attendance is slow and easy to falsify. Safeguard integrates with Hikvision/HikCentral biometric fingerprint terminals to automatically resolve who was present, late or absent, with an explicit evidence trail (`attendance_reconciliation_flags`, "Attendance Evidence Centre" per PR #57's title) for disputes — a recurring, heavily-revisited problem area (see `03-DEVELOPMENT-HISTORY.md`).
- **Payroll accuracy for a guard workforce with industry-specific deductions.** Guard-company payroll isn't just basic salary minus tax: it includes per-employee uniform deductions, attendance-driven absence/lateness deductions, and salary advances that must reconcile against final pay. Several PRs are explicitly about payroll "accuracy overhaul" and "financial transparency audit" (PR #46, #78, #82 titles).
- **"Terminal Dues"** — a distinct, guard-industry-specific billing/reconciliation workflow (its own `terminal_dues` table, its own multi-phase development arc: PRs #73–#77, #46) covering structured employee exits, batch management, variable uniform refunds and a "legacy payment allocation guard" to prevent double-payment. **[CONFIRMED]** by migration file `20260905000000_terminal_dues_separation_of_duties.sql` and `src/utils/permissions.ts` comments distinguishing `terminal_dues.approve`/`terminal_dues.pay` from a retired blanket `terminal_dues.process` permission "(separation-of-duties migration)".
- **Recruitment and employee lifecycle management** at a scale where spreadsheets break down (hundreds to low thousands of employees — see Known Scale below).
- **Compliance and auditability.** An immutable `audit_logs` table (confirmed write-only/no-update-no-delete policy per `SECURITY_REVIEW.md`'s authorization matrix) and a dedicated "Security" page/module suggest regulatory or ownership pressure to prove who changed what, when — plausible for a company handling guards' pay and personal data, and (per Terminal Dues' purpose) likely money owed to or by client companies as well.

## Intended Users & Operational Environment

**[CONFIRMED]** role model, from `src/utils/permissions.ts` and `SECURITY_REVIEW.md`'s authorization matrix:

- **Super Admin** — full cross-tenant/cross-region access, exempted from region restrictions (`is_super_admin` flag, checked throughout `permissions.ts`).
- **Business Admin / legacy `role_level = 1`** (`is_business_admin()`, `permissions.ts:93-99`) — tenant-wide access without the super-admin flag; historically the de facto "Administrator" account.
- **Legacy `role_level` scale 1–4** — an older, coarser model (`permissions.ts:209`, "every NEW functional-role account has role_level = ...") still supported for backward compatibility.
- **Newer, granular functional roles** — "HR Manager", "Accountant", "Operations Manager" named explicitly in `src/pages/Employees.tsx`'s own comments (e.g. "Accountant on Employees: no Add, no Edit, no Delete"), each mapped to specific permission keys (`employees.create`, `payroll.approve`, `terminal_dues.pay`, etc. — the full list is in `permissions.ts:10-70+`) rather than a single coarse level. **[INFERRED]** this granular model was introduced later to replace the all-or-nothing legacy levels — a concrete example of the product's RBAC evolving in place (see `03-DEVELOPMENT-HISTORY.md`).
- **Region-scoped access** — most roles are confined to one `region_id`; only Super Admin and Business Admin can act across regions (`canChooseAnyRegion`/`canActOnRegion` helpers referenced throughout `Employees.tsx`).

**Operational environment [INFERRED]**: office-based HR/payroll/finance staff using the web app from desktop browsers (the UI is desktop-first with `hidden md:` responsive patterns throughout, though `playwright.config.ts` does include a "mobile-chrome" project, implying at least baseline mobile support is tested), managing a distributed workforce of guards physically present at client sites equipped with Hikvision fingerprint terminals, not sitting at a desk themselves.

## Original Product Vision vs. Current State

**[INFERRED]**, from the mismatch between the product's own self-description and its actual feature count:

- The login page — the most "official" branding artifact in the repo — still describes the product narrowly as an **"HR & Payroll Management System"** (`Login.tsx:218-219`) with a tagline about managing "security personnel, process[ing] payroll, and streamlin[ing] human resources operations."
- The actual application today spans 54 page modules (`src/pages/`), including biometric hardware integration, shift/roster scheduling, a distinct Terminal Dues financial subsystem, recruitment, multi-format reporting, a user manual, and system/security administration — considerably broader than "HR & Payroll" branding suggests.
- **Conclusion [INFERRED]:** the product vision expanded substantially after an initial HR-and-payroll-focused launch, without the marketing copy being updated to match. This is a common and low-risk form of scope drift (the login page is cosmetic, not a spec), but it is worth flagging to product/architecture stakeholders as a documentation gap, not a functional one.
- Version numbers also disagree slightly: `package.json` reports `"version": "2.0.0"` while the login page footer says `v2.1.0` (`Login.tsx:331`) — **[CONFIRMED]** both literal strings exist; **[INFERRED]** one was not updated when the other changed, a minor but real inconsistency for whoever manages releases.

## Major Capabilities

Grouped by business function, **[CONFIRMED]** by the presence of a corresponding page/module in `src/pages/` (technical implementation status per feature is in `04-FUNCTIONAL-INVENTORY.md` — this section stays at the "what can the business do" level):

| Area | Capability |
|---|---|
| **Workforce records** | Employee master data, regions/companies/workstations, soft-delete with reason tracking, identifier-conflict detection (duplicate national ID/phone/account number), employee exits |
| **Attendance** | Biometric (HikCentral fingerprint) automatic attendance resolution, manual attendance entry, roster/shift scheduling (including recurring patterns and night shifts crossing midnight/month boundaries), an "Evidence Centre" for disputed attendance, month-end reconciliation protection |
| **Payroll & Pay** | Payroll processing/approval workflow, payslips, live/estimated vs. approved net-pay distinction, salary advances with approval and adjustment, payment status tracking (pending → processing → paid → confirmed/failed) across multiple Malawian bank/mobile-money pay points |
| **Terminal Dues** | A guard-industry-specific billing/reconciliation subsystem, separate from payroll, with its own approval/payment RPCs and double-payment guards |
| **Recruitment** | Applicant tracking through to employee conversion |
| **Reporting** | Financial, recruitment and operational reports, with view/export permission splits |
| **Compliance & Admin** | Immutable audit logging, a dedicated Security module, Regions Management, company-wide Settings (including a company logo), a built-in User Manual |

## Operational & Commercial Value

**[INFERRED]**: for the guard-company operator, Safeguard's value proposition is replacing manual, error-prone, dispute-heavy processes (paper attendance, spreadsheet payroll, ad-hoc terminal-dues reconciliation) with one connected system where attendance evidence, payroll figures and payment status are derived consistently and audibly from the same source of truth, reducing both labor-cost leakage (unverified attendance claims) and payroll disputes (every figure traceable to its evidence). The heavy, recurring investment in attendance-evidence correctness specifically (see the PR history in `03-DEVELOPMENT-HISTORY.md` — attendance-related fixes are the single largest recurring category across 88+ PRs) suggests this trust problem is the product's primary value driver, not a secondary concern.

As a packaged, multi-tenant system (not a bespoke one-off), it also has latent **commercial value as a vertical SaaS product** for other security-guarding companies — **[INFERRED]**, supported by the multi-tenant schema design, but not confirmed by any pricing, marketing, or multi-customer evidence found in this repository; today's evidence shows exactly one branded tenant ("Safeguard Security Services Ltd.").

## Differentiators

**[INFERRED]**, relative to generic HR/payroll SaaS:

1. **Biometric hardware integration as a first-class, not bolted-on, feature.** HikCentral/Hikvision fingerprint terminal integration has its own import pipeline, person-mapping UI, coverage-confirmation/evidence model, and multiple dedicated migrations and PRs (see `05-HARDWARE-INTEGRATIONS.md`) — this is deep integration work, not a CSV import.
2. **Guard-industry-specific financial logic** (Terminal Dues, uniform deductions, shift-pattern-aware attendance) that a generic payroll product would not model.
3. **Built for a specific regulatory/currency environment** (Malawian Kwacha, named local banks and mobile-money providers) rather than a generic international product.
4. **An unusually rigorous, self-documenting engineering culture for its size** — the repository itself contains multiple long-form audit/security/test/data-integrity reports (`AUDIT_REPORT.md` et al.) with "corrections from the first pass" sections that explicitly retract and fix earlier wrong claims. This is an engineering-process differentiator worth preserving culturally, not a product one — see `07-ENGINEERING-LESSONS.md`.

## Intended Final Product

**[INFERRED]** — no explicit roadmap document was found in this repository (flagged as a recovery gap in `10-EVIDENCE-AND-LIMITATIONS.md`):

- A fully multi-tenant vertical SaaS for security-guarding companies, where each tenant's attendance, payroll, terminal-dues and recruitment operations are run end-to-end through Safeguard, backed by verifiable biometric evidence rather than manual attestation.
- A system mature enough in its RBAC (granular functional permissions, not just coarse levels), audit trail, and financial-reconciliation logic to be sold to, or operated on behalf of, more than one guard-company client — the schema already supports this; go-to-market readiness is not evidenced either way in this repository.
- Given the volume and recency of attendance/payroll-correctness work (through PR #88, dated into December 2026 per commit history), the product is still in an active-hardening phase for its core trust guarantees (accurate attendance → accurate pay) rather than a feature-complete, "just add tenants" state. See `06-CURRENT-STATE.md` for the precise current snapshot.

---

*Document 1 of 10 — PROJECT FORGE engineering-intelligence recovery. See `00-INDEX.md` for the full set.*
