# Build order

Each phase ends with lint, type-check, tests, build and a short report. Stop for approval.

| Phase | Deliverable | Done when |
|---|---|---|
| 0 | pnpm monorepo, Next.js, NestJS, worker shell, Docker Compose (PostgreSQL, Redis), migration 0001 = `db/migrations/0001_init/migration.sql`, CI | clean clone installs, migrates, starts; db checks pass in CI |
| 1 | Auth, sessions, MFA, tenant context, permissions seed, branches, staff, platform onboarding | cross-tenant and cross-branch API tests pass |
| 2 | Patients, departments, doctors | reception registers and finds a patient |
| 3 | Sessions, serials, queue | parallel booking test never exceeds capacity |
| 4 | Catalog, referrers, orders, invoices, payments, receipt | price edits leave old bills unchanged; parallel payment test cannot overpay |
| 5 | Barcodes, samples, results, verification, approval | unauthorized role cannot approve |
| 6 | PDF reports, publish/amend, release policy, patient portal | patient cannot reach another patient's report; unpublished or held report is denied |
| 7 | Consultation and prescription | signed record cannot change |
| 8 | Refunds, cash close, commission, dashboard, exports, notifications | figures reconcile with source records |
| 9 | Hardening, E2E, restore drill, security review, pilot UAT | PRD launch gate signed off |

Planning estimate for a small team: 4–7 months. Re-estimate after Phase 1.

Before Phase 4, visit at least one diagnostic centre and settle `OPEN_QUESTIONS.md` items 1–5.
