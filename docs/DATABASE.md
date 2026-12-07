# Database guide

`db/migrations/0001_init/migration.sql` (plus later migrations) is authoritative. Columns are documented there; this file explains the model.

## Map
| Area | Tables |
|---|---|
| Platform | plans, tenants, subscriptions |
| Identity | users, memberships, roles, permissions, role_permissions, membership_branch_roles, user_sessions, auth_tokens, user_recovery_codes |
| Organization | branches, departments, counters |
| Patient | patients, patient_consents, patient_user_links |
| Chamber | doctors, doctor_schedules, doctor_sessions, appointments |
| Clinical | encounters, encounter_addenda, prescriptions, prescription_items |
| Catalog | tests, test_parameters, reference_ranges, branch_test_prices, test_packages, test_package_items |
| Referral | referrers, commission_rules, commission_entries |
| Lab | lab_orders, lab_order_items, samples, sample_order_items, sample_events, lab_results, lab_result_values, critical_acknowledgements |
| Report | files, report_versions, report_results |
| Billing | invoices, invoice_items, cash_sessions, payments, refunds, view invoice_balances |
| Governance | audit_events, notification_jobs, outbox_events |

`0003_order_idempotency` adds `lab_orders.idempotency_key` (unique per tenant) so a retried order cannot bill twice.

`0004_reports_portal` adds `report_releases` (append-only), the policies that let a patient find their own links, and `portal_claim` tokens.

`0005_clinical` allows one account per doctor, one consultation per serial and one draft and one signed prescription per consultation, adds `prescriptions.signed_header` (doctor and patient as printed at signing) and refuses an addendum on an unsigned consultation.

`0006_cash_commission` lets a cash session only be closed (never edited), requires its expected cash to equal the float plus its payments less its refunds, admits only cash handled by the session's own cashier while it is open, makes commission rules append-only and refuses a commission reversal larger than what was earned.

## State machines (enforced by triggers)
- Appointment: booked → checked_in → in_consultation → completed; cancelled, no_show
- Sample: pending → collected → received; collected/received → rejected (replacement sample points back with `replaces_id`)
- Result: draft → submitted → verified → approved; submitted/verified → draft
- Report: published → superseded or revoked
- Invoice: draft → issued → void. Paid/partial/due are derived from `invoice_balances`, never stored.

## Enforced by the database
Tenant isolation; branch scope on tables with `branch_id`; same-tenant references; append-only money, audit, sample and consent history; locked signed/approved/published records; invoice items equal subtotal; no overpayment or over-refund; session capacity.

## Enforced by the application (must be tested there)
- Permissions per action.
- Branch scope for child tables without `branch_id` (for example order items and results): always reach them through their parent.
- Portal users see only their linked patients (RLS stops at tenant level).
- Report release policy for dues; published report covers the intended results.
- Reference range selection and flagging; discount limits; commission calculation.
- `updated_at`.
- Session status changes, no booking after a session ends, one patient with the doctor at a time (all under a lock on the session row). Serial and capacity are the database trigger.
- Patient number: `next_number('patient')`, shown as `P-000001` (format to be confirmed). Duplicate check is a warning, not a constraint.

## Not yet in the schema
Tenant branding/report templates, diagnosis coding, patient documents, merge-request approval. Add each by migration in its roadmap phase.

## Verified
`0002_auth_access` seeds the `standard` plan, the permissions and, per tenant through `seed_tenant_roles()`, the role presets.

`db/run-tests.ps1` passed on PostgreSQL 18.6. Not run on 15–17. Parallel-request behaviour of the serial and payment locks has not been load tested.
