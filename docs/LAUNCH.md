# Launch readiness

**The system is not ready for real patients.** Code checks passing does not close the PRD launch gate.

## Launch gate
| Item (PRD) | State | Who closes it |
|---|---|---|
| Isolation tests | Automated: `db/tests/security.sql`, `apps/api/test/e2e.test.mjs` and the per-module tests | developer, on every change |
| Restore drill | Script passes on development data (`pnpm db:restore-drill`). Not done on a production backup; no point-in-time recovery, so the 15 minute RPO is not met | operator |
| Independent security review | **Not done.** The review below is by the author of the code | external tester |
| Clinical sign-off of catalogue, ranges, report templates | **Not done** | pathologist |
| Legal review (Personal Data Protection Act, hosting location, referral commission, printed prescription) | **Not done** | Bangladeshi lawyer |
| Staff UAT | **Not done**, script below | the pilot centre |
| Reconciled data migration | **Not done**, no import tool | centre and developer |

## Blockers found in our own review
1. No real email or SMS service. The API refuses to start with `NODE_ENV=production`.
2. Report files are in a local directory, without backup or malware scanning. Move to private object storage.
3. Any role with `patient.read` sees every patient of the organization, although SECURITY.md limits doctors, lab and cashiers (OPEN_QUESTIONS 13).
4. No platform support access procedure. (The audit log viewer is at `/app/audit`; it has no export.)
5. No hosting, TLS, secret manager, monitoring, alerting or error tracking has been set up.
6. The worker does nothing yet: PDFs, messages and exports run inside the request.
7. Rate limits cover sign-in, password reset, two-step setup and patient search. There is no limit per network address and none on the public queue screen; set both at the reverse proxy.
8. The Content-Security-Policy does not restrict scripts.
9. A Linux server needs a Bangla font for reports; not tried.
10. Not measured: API response time, load, WCAG 2.2 AA, screens at 360 px across all pages.
11. No browser-driven end-to-end test; the journey test calls the API.

## Pilot UAT
Use invented patients. Each line is done by the person who will do it daily; write down what was slow or confusing.

| # | Role | Task | Expected |
|---|---|---|---|
| 1 | Owner | Add branch, departments, tests with prices, doctors; invite staff; link the doctor's account | everyone can sign in and sees their pages |
| 2 | Reception | Register a patient in Bangla and find them again by phone | no duplicate created |
| 3 | Reception | Book a serial and show the queue screen | numbers only, no names |
| 4 | Doctor | Call in, write the note, sign, prescribe, print | signed record cannot be edited; print is usable |
| 5 | Reception | Bill two tests with a discount (admin) | receipt matches the price list |
| 6 | Cashier | Open drawer, take part payment, print receipt, close drawer | expected cash equals counted |
| 7 | Lab | Print barcode, collect, receive, reject one sample | label scans; rejection asks a reason |
| 8 | Lab approver | Enter, verify, approve, publish; then amend | old version stays |
| 9 | Patient | Open the portal on a phone; try before and after paying | held while money is due |
| 10 | Admin | Refund, void a wrong bill | totals on the reports page follow |
| 11 | Owner | Compare the reports page and CSV with the day's paper records | they agree |
