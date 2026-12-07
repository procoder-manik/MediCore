# MediCore — instructions for Claude Code

Multi-tenant cloud SaaS for diagnostic centres and clinics in Bangladesh. Bangla + English, BDT, Asia/Dhaka.

## Read first
1. `docs/PRD.md` — scope and acceptance criteria
2. `docs/ARCHITECTURE.md` — stack, modules, request flow, API
3. `db/migrations/0001_init/migration.sql` + `docs/DATABASE.md` — the schema is the source of truth for names and rules
4. `docs/SECURITY.md`
5. `docs/UI_UX.md` + `ui/mockup.html`
6. `docs/ROADMAP.md` — build order
7. `docs/OPEN_QUESTIONS.md`

`archive/` holds superseded drafts. Do not read or follow it.

## Rules
1. Build one roadmap phase at a time, then stop and report.
2. Never trust tenant, branch, role, price, total or status from the client.
3. Every request transaction does `SET LOCAL app.tenant_id / app.user_id / app.branch_ids`. The API connects as a login role that is a member of `medicore_app`, never as the schema owner.
4. Every new table with tenant data gets `tenant_id`, composite tenant foreign keys, forced RLS (plus `branch_scope` when it has `branch_id`) and a check in `db/tests/security.sql`.
5. Schema changes go through migrations. Migrations in `db/migrations/` are hand written SQL, applied by `pnpm db:migrate`; never generate them with `prisma migrate dev` (it cannot express RLS or triggers). After a migration run `pnpm db:pull`.
6. Do not weaken a constraint, trigger or policy to make a feature pass. Raise it instead.
7. Signed notes, approved results, published reports, issued invoices and payments are never edited; use versions, addenda, voids or refunds.
8. No AI diagnosis, prescribing, result approval or report publishing.
9. UI text only through `bn` / `en` translation files.
10. Synthetic data only. No secrets or `.env` in the repository.
11. Report tests as passing only if you ran them. List what was not run.
12. A clinical or legal ambiguity goes to `docs/OPEN_QUESTIONS.md`; do not guess.

## Checks
```
powershell -ExecutionPolicy Bypass -File db/run-tests.ps1
pnpm check
```
`pnpm check` needs a migrated database and Redis (see README).
