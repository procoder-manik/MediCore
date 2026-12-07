# Architecture

## Stack
Next.js (App Router) + TypeScript + Tailwind + shadcn/ui; TanStack Query; React Hook Form + Zod. NestJS REST API with OpenAPI. PostgreSQL 15+ with Prisma client. Redis + BullMQ. Private S3-compatible storage. Docker Compose locally, GitHub Actions CI, Sentry/OpenTelemetry. Pinned in Phase 0: Node 24, pnpm 12, TypeScript 5.9 (not 7 yet: tooling), Next.js 16, NestJS 12 (ESM), Prisma 7 (8 is still a release candidate). Phase 1 uses the Prisma client (`pnpm db:pull` regenerates `db/schema.prisma` after a migration). shadcn/ui, TanStack Query, React Hook Form and OpenAPI are not added yet; the Phase 1 screens did not need them.

Modular monolith: one API and one worker. No microservices in v1.

```
Browser (staff, portal)
  → Next.js → HTTPS → WAF/proxy → NestJS API ─┬─ PostgreSQL (RLS)
                                              ├─ Redis → worker (PDF, SMS/email, exports)
                                              └─ private object storage
```

## Repository
```
apps/web  apps/api  apps/worker
packages/        # add contracts/ui only when two apps need the same code
db/  docs/  ui/  infra/docker  scripts/
```

## API modules
auth, tenancy, access, patients, directory (departments, doctors), scheduling, clinical, catalog, referrals, orders, samples, results, reports, billing, portal, notifications, analytics, audit, platform.
A module owns its controller, DTOs, service, queries and tests; others call its exported service only.

## Request flow
1. Session cookie → user.
2. Chosen tenant must be an active membership (read from `memberships` under the signed-in user's own-row policy), or a verified patient link for the portal.
3. Load branch assignments and permissions.
4. Permission guard on the route.
5. One transaction: `SET LOCAL app.tenant_id`, `app.user_id`, `app.branch_ids`, then queries.
6. Resource check in the service; audit sensitive actions in the same transaction.

Use `set_config(name, value, true)` through Prisma's interactive transaction so values never leak across pooled connections.

## Consistency
- Business numbers: `next_number(type, period)`.
- Idempotency key on payment, refund and order creation.
- Async work: write `outbox_events` in the business transaction; the worker publishes and marks processed. Jobs carry IDs only.
- The worker connects with the same restricted role and sets tenant context per job. It needs a narrow function to list pending outbox rows across tenants; add it in the phase that introduces the worker.
- Platform onboarding is an operator command (`pnpm platform:create-tenant`) using the owner connection. A platform admin service with its own database role (no patient or clinical tables) is not built.

## API conventions
Prefix `/api/v1`; errors `{code, message, requestId, fields?}`; bounded pagination; ISO 8601 UTC.

```
POST /auth/login · /auth/logout · /auth/password/forgot · /auth/password/set · /auth/mfa/setup · /auth/mfa/enable · GET /me · GET /context
PUT /staff/:id/status
GET|POST /branches · /staff · /roles
POST /patients · /patients/search (term in the body, not the URL) · GET|PUT /patients/:id
GET|POST /departments · /doctors · PUT /doctors/:id
GET|POST /schedules · PUT /schedules/:id/remove
GET|POST /doctor-sessions · POST /doctor-sessions/generate · PUT /doctor-sessions/:id/status
GET /doctor-sessions/:id/appointments · POST /appointments · PUT /appointments/:id/status
GET /public/queue/:tenant/:branch/:session   (no sign-in; serial numbers and doctor name only)
GET|POST /catalog/tests · PUT /catalog/tests/:id · PUT /catalog/tests/:id/branch-price
GET|POST /catalog/packages · PUT /catalog/packages/:id · GET|POST /referrers
POST /orders   (patient, test and package ids, idempotencyKey; the server prices and issues the invoice)
POST /invoices/search · GET /invoices/:id · POST /invoices/:id/payments · POST /invoices/:id/void
GET|POST /catalog/tests/:id/parameters · PUT /catalog/parameters/:id · PUT /catalog/parameters/:id/range
GET /lab/worklist?q= · PUT /lab/samples/:id/status · GET /lab/items/:id
PUT /lab/items/:id/result · POST /lab/items/:id/result/status · POST /lab/items/:id/critical-ack
PUT /doctors/:id/account · GET /clinic/queue
POST /encounters · GET|PUT /encounters/:id · PUT /encounters/:id/prescription
POST /encounters/:id/sign · /encounters/:id/addenda · /prescriptions/:id/sign
GET|POST /catalog/tests · /catalog/packages · /referrers · /commission-rules
POST /orders · GET /orders/:id · POST /orders/:id/cancel
POST /orders/:id/samples · /samples/:id/transitions
POST /order-items/:id/results · /results/:id/submit · /verify · /approve · /amend
GET|POST /lab/orders/:id/reports · POST /lab/items/:id/amend · POST /reports/:id/revoke|release · GET /reports/:id/download
POST /payments/:id/refunds · GET|POST /cash-sessions · POST /cash-sessions/:id/close
GET /dashboard · /commission · /exports/collections|dues|commission   (?from&to, Dhaka dates)
POST /commission-rules · /notifications/:id/retry
POST /patients/:id/portal · GET /portal · GET /portal/reports/:tenant/:id/download
GET  /audit-events
```

## Reports
The API prints each PDF with the Chrome or Edge installed on the server (`puppeteer-core`; set `CHROME_PATH` if it is elsewhere). A Linux server also needs a Bangla font such as Noto Sans Bengali. Files are kept in `FILES_DIR` (default `.local/files`), outside the web root; move them to private S3-compatible storage before production. Printing happens in the request: the worker is not built yet.

## Notifications and exports
A message is stored with the action that causes it and sent right after; a failed one can be sent again. Until an SMS provider is chosen it is written to `MAIL_FILE.notices` with the template name only. CSV exports are built in the request and refuse more than 10,000 rows.

## Operations
Before launch see `LAUNCH.md`. `pnpm db:restore-drill` restores a backup into a throwaway database and compares rows, policies, triggers, grants and report files.

Environments: local, staging, production. Health checks, retry with dead-letter queue, encrypted backups with point-in-time recovery, quarterly restore drill, migrations released as a reviewed step.

## Later integrations
Adapters for FHIR, HL7 v2, ASTM analyzers and DICOM/PACS. A device is "supported" only after testing the exact model and protocol.
