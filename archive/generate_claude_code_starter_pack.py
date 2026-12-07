from pathlib import Path
import zipfile, textwrap

root = Path("/mnt/data/MediCore_Claude_Code_Starter")
(root / "docs").mkdir(parents=True, exist_ok=True)
(root / "prompts").mkdir(parents=True, exist_ok=True)

files = {
"README.md": """
# MediCore — Claude Code Starter Pack

MediCore is a cloud-based, multi-tenant SaaS for diagnostic centers and clinics in Bangladesh.

## Locked product decisions
- Product: MediCore
- Customers: Diagnostic Centers + Clinics
- Deployment: Cloud SaaS
- Patient experience: Responsive web application
- Languages: Bangla + English
- Bangladesh-first defaults: BDT and Asia/Dhaka timezone

## How to use
1. Extract this ZIP into a dedicated project folder.
2. Open the extracted folder in VS Code.
3. Start Claude Code from the project root.
4. Ask Claude Code to read `CLAUDE.md`, `README.md`, and all files under `docs/`.
5. Start with `prompts/00_MASTER_BUILD_PROMPT.md`.
6. Build phase by phase. Review migrations, tests, security, and tenant isolation after each phase.

## Recommended stack
- Frontend: Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui
- Backend: NestJS modular monolith + REST/OpenAPI
- Database: PostgreSQL + Prisma
- Background jobs/cache: Redis + BullMQ
- Private files: S3-compatible object storage
- Testing: unit, integration, Playwright E2E
- Deployment: Docker + managed database/storage

This is an engineering/product specification, not legal, medical, tax, or regulatory advice. Validate local requirements with qualified experts and pilot customers before production launch.
""",
"CLAUDE.md": """
# Claude Code Instructions — MediCore

## First actions
Read README.md and every file in docs/ before implementation. Inspect the repository. Present a phased plan and unresolved assumptions before broad coding.

## Product constraints
- MediCore: cloud SaaS for diagnostic centers and clinics.
- Responsive staff/admin web app and patient portal.
- Bangla and English from the beginning.
- Default timezone Asia/Dhaka; default currency BDT.
- MVP is not a full hospital ERP.

## Architecture
- TypeScript monorepo.
- apps/web: Next.js App Router.
- apps/api: NestJS modular monolith.
- PostgreSQL + Prisma.
- Redis + BullMQ for background jobs.
- Private S3-compatible object storage.
- REST API with OpenAPI.
- Do not introduce microservices for MVP.

## Security — mandatory
- Every tenant-owned record must be scoped by tenant_id.
- Derive tenant and permissions from authenticated server context, never trust a client-supplied tenant ID.
- Enforce tenant and branch scope in every query.
- Add automated cross-tenant isolation tests.
- Use least-privilege RBAC and deny by default.
- Hash passwords with Argon2id or a well-maintained equivalent.
- Use secure HttpOnly SameSite cookies; protect state-changing requests against CSRF where applicable.
- Validate every input server-side.
- Keep secrets in environment variables; never commit .env.
- Do not expose patient data in logs, URLs, analytics, or errors.
- Audit sensitive actions, including result changes, report publication/amendment, billing adjustments, role changes, and exports.
- Private files require authorization and short-lived signed URLs.
- Never claim compliance certification unless independently verified.

## Engineering rules
- Use migrations for schema changes.
- Add unit, integration, and E2E tests.
- Include loading, empty, error, and success states.
- Ensure accessibility and responsive behavior.
- Store translations in locale files; no hardcoded UI strings.
- Store timestamps in UTC; display in tenant timezone.
- Use decimal/numeric types for money, never floating point.
- Use explicit status enums and documented state transitions.
- Use synthetic test data only.

## Definition of done
1. API and UI implemented.
2. Server-side authorization and tenant scoping verified.
3. Validation and safe error handling added.
4. Tests added and run.
5. Responsive and accessible states checked.
6. Bangla and English labels added.
7. Audit events added where needed.
8. OpenAPI/docs updated.
9. No secrets or real patient data committed.
""",
"docs/01_FINAL_MVP_SCOPE.md": """
# Final MVP Scope

## Product summary
MediCore manages core diagnostic-center and clinic operations: patient registration, appointments, test orders, sample collection, lab results, report delivery, basic consultations, billing, and operational reporting.

## MVP goals
- Replace paper/spreadsheet workflows for core operations.
- Track each diagnostic order from booking to report delivery.
- Improve patient access to appointments, invoices, and published reports.
- Give managers visibility into revenue, pending samples, and pending reports.
- Protect data between independent SaaS tenants.

## Roles
Platform: SaaS Super Admin.
Tenant: Owner/Organization Admin, Branch Manager, Receptionist, Doctor, Lab Technician, Lab Manager/Pathologist, Accountant/Cashier, Patient.
Roles are permission presets; authorization must be granular and configurable.

## MVP modules

### 1. SaaS tenancy and setup
- Organization onboarding and tenant status (trial/active/suspended).
- Branch management.
- Staff invitations and role/branch assignments.
- Tenant branding: logo, report header/footer, contact details.
- Basic plan limits can be staged.

### 2. Authentication and access
- Staff sign-in/out, password reset, invitation flow.
- Patient account claim/link flow with verification.
- Session management, rate limiting, account lockout.
- RBAC and branch restrictions.

### 3. Patient management
- Create/search/update patient.
- Tenant-unique patient/MR number.
- Bangla and English names, phone, optional email, DOB, sex, address, emergency contact.
- Duplicate suggestions; never auto-merge.
- Patient timeline: appointments, orders, reports, encounters, invoices.

### 4. Staff and doctor directory
- Staff profiles, designation, specialty, branch assignment.
- Doctor profile and consultation fee.
- Weekly availability, leave, blocked time.

### 5. Appointments and serials
- Staff and patient-portal appointment booking/request.
- Doctor, branch, date/time slot, visit type, reason.
- Slot capacity and conflict prevention.
- Statuses: booked, confirmed, checked_in, completed, cancelled, no_show.
- Walk-in registration and reschedule/cancel history.

### 6. Test catalog and orders
- Test code/name (Bangla/English), category, department, specimen, preparation instructions, turnaround estimate, price.
- Test packages.
- Test order creation with price snapshots and unique accession/order number.
- Order workflow statuses from draft through published/cancelled.
- Printable receipt and barcode/QR label.

### 7. Sample and laboratory workflow
- Sample collection/receipt/rejection/recollection.
- Work queue by department and status.
- Result entry: numeric, text, qualitative; units and reference ranges.
- Draft, submit, verify, publish workflow.
- Version history; published report amendments create a new version and reason.

### 8. Reports and patient delivery
- Branded PDF report.
- Authorized staff print/download.
- Patient portal access to published reports.
- Optional notification event on publication.
- Public report lookup, if enabled, must use an unguessable token plus additional verification.

### 9. Basic clinic consultation
- Doctor queue and patient encounter.
- Complaint, history, examination, assessment, plan.
- Written prescription: medicine, dose, frequency, duration, instructions.
- Follow-up date and printable prescription.
- No pharmacy inventory in MVP.

### 10. Billing and payments
- Invoices for tests, packages, consultation, and configured services.
- Line-item price snapshots, discounts, configurable tax/VAT, totals, paid/due.
- Partial payments and payment methods (cash, bank, MFS, external card record).
- Receipts, daily collection, due list.
- Refund/void requires permission, reason, and audit.
- Never store card credentials.

### 11. Dashboard and reports
- Today's appointments, new patients, orders, pending samples/results, reports ready, collections, due.
- Date and branch filters.
- Sales/collection, due, test volume, appointment volume, doctor activity, pending workflow.
- Permission-controlled CSV export.

### 12. Patient portal
- Secure login/account claim.
- Profile, appointments, invoices, receipts, published reports.
- Responsive web UI and Bangla/English switch.

### 13. Settings and audit
- Organization/branch settings, locale, timezone, currency, numbering.
- Catalog, packages, staff, roles, notification settings.
- Audit log for privileged users.

## Explicitly out of MVP
- Inpatient admission, beds, wards, OT.
- Pharmacy stock, purchasing, dispensing, batch/expiry.
- Insurance/TPA claims.
- Full accounting ledger, payroll, HR, procurement.
- PACS/DICOM archive and imaging viewer.
- AI diagnosis or automated interpretation.
- Telemedicine.
- Government/national health-record integrations.
- Native mobile apps.
- Analyzer machine integrations.
- Reagent inventory, QC, calibration.
- Automated WhatsApp/SMS until provider and cost are confirmed.

## Critical user journeys
1. Register patient → create test order → invoice/payment → collect sample → enter result → verify → publish PDF → patient downloads report.
2. Create doctor schedule → book appointment → check in → consultation → prescription → payment.
3. Patient login → view appointment → view published report → download receipt.
4. Tenant admin invites staff → assigns role/branch → staff sees only authorized records.

## Pilot success metrics
- Most test orders in pilot centers are tracked end-to-end in MediCore.
- No cross-tenant data exposure in automated tests or security review.
- Receptionist can register a returning patient and create an order quickly.
- Lab staff can find pending work and enter results without spreadsheets.
- Daily collections reconcile with payment records.

## Validate with pilot customers
- Patient ID/accession numbering format.
- Branch-specific pricing requirements.
- VAT/tax and invoice rules.
- Report fields, signatures, credentials, and retention.
- Patient identity verification for online reports.
- SMS/WhatsApp provider, cost, and consent.
""",
"docs/02_UI_UX_PAGE_SPECIFICATION.md": """
# Detailed UI/UX Page Specification

## Design direction
Trustworthy, calm clinical SaaS. Light neutral canvas, white surfaces, deep blue primary, teal accent, restrained status colors, clear typography, generous spacing, minimal shadows. Use Inter plus a properly licensed Bengali UI font such as Noto Sans Bengali. Statuses must include text, not color alone.

## Global staff shell
- Sidebar: Dashboard, Patients, Appointments, Orders, Samples/Lab, Reports, Consultations, Billing, Catalog, Staff, Analytics, Settings.
- Topbar: branch selector, global search, language switch, notifications, help, user menu.
- Collapsible sidebar on tablet; drawer on mobile.
- Global search across patient ID/name/phone, accession/order, invoice, subject to permissions.

## Patient portal shell
- Tenant logo, Home, Appointments, Reports, Payments, Profile, language switch.
- Mobile bottom navigation may be used.
- Never expose staff-only operational data.

## Page specifications

### P01 Staff sign-in
Email/phone, password, show/hide, forgot password, language toggle. Include validation, invalid credentials, locked/rate-limited, and server-error states. Avoid user enumeration.

### P02 Tenant onboarding
Wizard: organization profile → first branch/timezone → owner account → locale/currency → review/create. Save/resume if interrupted.

### P03 Dashboard
KPI cards: appointments, new patients, orders, pending samples, pending results, reports ready, collections, due. Add appointment timeline, lab workload, recent payments, quick actions. Date/branch filters. Empty state with onboarding tasks.

### P04 Patient list
Search, branch/date filters, Add Patient. Columns: patient ID, name, phone, age/sex (permission-based), last visit, actions. Mobile cards. Duplicate suggestions; no auto-merge. Export requires permission/audit.

### P05 Patient create/edit
Identity: Bangla/English name, DOB, sex. Contact: phone, email, address. Additional: emergency contact, restricted notes, consent and communication preference. Validate phone and DOB. Show generated patient ID.

### P06 Patient detail
Header with name, patient ID, phone, quick actions. Tabs: Overview, Appointments, Test Orders, Reports, Consultations, Invoices, Activity. Enforce record-level access.

### P07 Appointment calendar/list
Day/week/list views; doctor/branch filters. Booking drawer: patient, doctor, branch, date, slot/serial, visit type, reason. Statuses: booked, confirmed, checked-in, completed, cancelled, no-show. Server-side conflict checks. Accessible list alternative to calendar.

### P08 Doctor schedule
Weekly availability, breaks, slot duration/capacity, leave/block-out dates. Warn before changing availability where appointments exist. Use tenant timezone.

### P09 Test catalog
Search by code/category/department/status. Fields: bilingual names, code, specimen, preparation, turnaround, reference template, price, tax category, active. Deactivate rather than hard-delete referenced tests.

### P10 Package editor
Package code/name, description, included tests, package price, active status. Show sum vs package price. Snapshot prices on order.

### P11 Create test order
Select patient → tests/packages → referring doctor/branch/notes → review price/discount/tax/total → create. Show order/accession number and print receipt/label. Server recalculates all amounts.

### P12 Order details
Order number, patient, date, branch, status, balance. Show ordered tests, sample status, result progress, invoice/payment, report history, and timeline. Actions are permission/state dependent; destructive actions require reason.

### P13 Sample collection queue
Filters: branch, department, date, sample status. Show accession, minimum patient identity, test, specimen, status. Actions: collect, receive, reject, recollect. Capture actor/time; rejection requires reason.

### P14 Lab work queue
Pending, in progress, draft results, ready for verification. Technician opens authorized order item and enters result. Prevent invalid work on cancelled/rejected samples unless override permission.

### P15 Result entry
Analyte/parameter, value, type, unit, reference range, flag, comment. Numeric/text/qualitative. Prior result only if permitted and clearly dated. Save draft/submit. Version all edits.

### P16 Verification and publication
Review patient identity, tests, values, units, ranges, flags, notes. Verify captures verifier/time/credential text. Publish creates immutable report version and PDF. Amendment creates new version and reason. Notify only if enabled and consented.

### P17 Reports list
Date/branch/test/patient/status filters. View, print, download, publish actions by permission. Audit report access and restrict bulk exports.

### P18 Consultation queue
Doctor sees daily appointments and checked-in patients. Encounter fields: complaint, history, exam, assessment, plan. Prescription items: medicine, dose, route, frequency, duration, instructions. Save draft/complete. No inventory/dispensing.

### P19 Invoice and checkout
Line items, subtotal, discount, tax, total, paid, due. Capture amount/method/reference. Partial payment supported. Receipt preview/print. Refund/void require permission/reason/audit. Decimal-safe math.

### P20 Billing and collections
Invoice date, branch, method, status filters. Invoice, patient, total, paid, due columns. Daily collection by method. CSV export controlled and audited.

### P21 Patient portal home
Next appointment, latest report status, outstanding payment, quick links. Do not expose sensitive results in notification previews.

### P22 Patient appointments
Upcoming/past appointments; request, cancel, reschedule under tenant policy. Show doctor, branch, date/time, booking reference, status.

### P23 Patient reports
Only published reports for authenticated linked patient. Secure PDF access through authorization and short-lived signed URL. Public lookup requires unguessable token plus verification.

### P24 Patient payments/profile
Invoices, receipts, payment status, editable allowed profile fields. Patient cannot change patient ID, clinical results, invoice totals, or verification state.

### P25 Staff and roles
Invite/deactivate staff, assign branches, edit permission matrix. Protect last tenant owner/admin. Show invite status/expiry.

### P26 Settings
Organization, branches, branding, numbering, locale/timezone, tax config, appointment rules, report template, notifications. Sensitive changes audited.

### P27 Analytics
Revenue vs collection, test volume, appointment volume, doctor activity, due aging, lab turnaround. Date/branch filters. Define metrics and timezone boundaries.

### P28 Audit log
Filter actor/action/module/date/target. Redact secrets and unnecessary clinical data. Tenant users cannot edit/delete audit events.

### P29 Platform admin
Tenant list/status/plan/usage. Suspend/reactivate. Support access must be time-limited, reason-coded, and audited; avoid casual patient-data access.

## Shared interaction standards
- Server-side table pagination, sorting, filtering.
- Inline validation and form error summary.
- Confirm irreversible actions.
- Toasts, skeletons, empty states, actionable errors.
- UTC storage; tenant-timezone display.
- BDT decimal-safe money.
- All strings localized in en/bn dictionaries.
- Keyboard accessibility, semantic headings, labels, contrast, focus states.
- Patient portal fully mobile responsive; staff flows degrade gracefully.

## Core components
Button, Input, PhoneInput, Select, Combobox, DatePicker, TimePicker, DataTable, StatusBadge, Tabs, Dialog, Drawer, Toast, Card, StatCard, EmptyState, Skeleton, Pagination, SearchBar, FilePreview, ConfirmDialog, LanguageSwitcher, BranchSwitcher, PermissionGate.
""",
"docs/03_DATABASE_DATA_DICTIONARY.md": """
# Database Data Dictionary

## Conventions
- PostgreSQL; UUID primary keys.
- `created_at`, `updated_at` are TIMESTAMPTZ stored in UTC.
- Tenant-owned tables include `tenant_id NOT NULL`; branch-scoped rows include `branch_id`.
- Money uses NUMERIC(12,2), never float.
- Use restrictive deletion for clinical/billing history.
- Use immutable snapshots for historical prices and published reports.
- JSONB is for flexible metadata only, not core relational fields.

## Identity and tenancy

### tenants
`id UUID PK`; `name VARCHAR(180)`; `slug VARCHAR(100) UNIQUE`; `organization_type` (diagnostic/clinic/both); `status` (trial/active/suspended/cancelled); `timezone` default Asia/Dhaka; `locale` (en/bn); `currency CHAR(3)` default BDT; `phone`; `email`; `address`; `logo_file_id UUID nullable`; timestamps.

### branches
`id UUID PK`; `tenant_id FK`; `name`; `code`; `phone`; `email`; `address`; `timezone nullable`; `is_active BOOLEAN`. Unique `(tenant_id, code)`.

### users
`id UUID PK`; `email CITEXT nullable`; `phone`; `password_hash`; `full_name`; `preferred_locale`; `status` (invited/active/locked/disabled); `email_verified_at`; `phone_verified_at`; `last_login_at`.

### tenant_memberships
`id UUID PK`; `tenant_id FK`; `user_id FK`; `status`; `is_owner BOOLEAN`; `joined_at`. Unique `(tenant_id,user_id)`.

### roles
`id UUID PK`; `tenant_id nullable` (null for platform roles); `name`; `key`; `description`; `is_system`.

### permissions
`id UUID PK`; `key UNIQUE` (e.g. report.publish); `module`; `description`.

### role_permissions
Composite PK `(role_id, permission_id)`.

### membership_roles
Composite PK `(membership_id, role_id)`.

### membership_branches
Composite PK `(membership_id, branch_id)`.

## Patient and clinical directory

### patients
`id UUID PK`; `tenant_id FK`; `patient_number`; `name_en`; `name_bn`; `phone`; `email`; `date_of_birth DATE`; `sex`; `address`; `emergency_contact_name`; `emergency_contact_phone`; `communication_preference`; `notes`; `created_by`; timestamps. Unique `(tenant_id,patient_number)`. Index `(tenant_id,phone)`, `(tenant_id,name_en)`, `(tenant_id,name_bn)`.

### patient_user_links
`id`; `tenant_id`; `patient_id`; `user_id`; `relationship` (self/guardian/authorized); `verified_at`; `status`. Unique `(tenant_id,patient_id,user_id)`.

### departments
`id`; `tenant_id`; `name_en`; `name_bn`; `code`; `is_active`. Unique `(tenant_id,code)`.

### staff_profiles
`id`; `tenant_id`; `user_id`; `employee_code`; `designation`; `department_id`; `is_doctor`; `is_active`.

### doctors
`id`; `tenant_id`; `staff_profile_id`; `specialty`; `qualifications`; `registration_number` (only if operationally required); `default_consultation_fee NUMERIC(12,2)`; `is_active`.

## Scheduling

### doctor_schedules
`id`; `tenant_id`; `branch_id`; `doctor_id`; `weekday SMALLINT`; `start_time TIME`; `end_time TIME`; `slot_minutes SMALLINT`; `capacity SMALLINT`; `effective_from DATE`; `effective_to DATE nullable`; `is_active`.

### schedule_blocks
`id`; `tenant_id`; `branch_id`; `doctor_id`; `starts_at TIMESTAMPTZ`; `ends_at`; `reason`; `created_by`.

### appointments
`id`; `tenant_id`; `branch_id`; `appointment_number`; `patient_id`; `doctor_id`; `starts_at`; `ends_at`; `visit_type`; `reason`; `status` (booked/confirmed/checked_in/completed/cancelled/no_show); `booked_by`; `cancellation_reason`; timestamps. Unique tenant appointment number. Index tenant/branch/time, tenant/doctor/time, tenant/patient/time.

## Catalog and orders

### test_categories
`id`; `tenant_id`; `name_en`; `name_bn`; `code`; `is_active`.

### tests
`id`; `tenant_id`; `department_id`; `category_id`; `code`; `name_en`; `name_bn`; `specimen`; `preparation_instructions`; `turnaround_minutes`; `default_price NUMERIC(12,2)`; `is_active`; `result_template_id`. Unique `(tenant_id,code)`.

### test_packages
`id`; `tenant_id`; `code`; `name_en`; `name_bn`; `description`; `package_price NUMERIC(12,2)`; `is_active`.

### test_package_items
Composite PK `(package_id,test_id)` plus `quantity INTEGER DEFAULT 1`.

### test_orders
`id`; `tenant_id`; `branch_id`; `order_number`; `patient_id`; `referring_doctor_id`; `ordered_at`; `status`; `subtotal`; `discount_total`; `tax_total`; `grand_total` (all NUMERIC(12,2)); `notes`; `created_by`. Unique `(tenant_id,order_number)`.

### test_order_items
`id`; `tenant_id`; `order_id`; `test_id nullable`; `test_code_snapshot`; `test_name_en_snapshot`; `test_name_bn_snapshot`; `specimen_snapshot`; `quantity`; `unit_price`; `discount_amount`; `tax_amount`; `line_total`; `status`. Snapshot fields preserve historical order details.

### order_status_history
`id`; `tenant_id`; `order_id`; `from_status`; `to_status`; `reason`; `changed_by`; `changed_at`.

## Samples and results

### samples
`id`; `tenant_id`; `branch_id`; `order_item_id`; `sample_number`; `specimen_type`; `status` (pending/collected/received/rejected/recollection_required); `collected_at`; `collected_by`; `received_at`; `received_by`; `rejection_reason`; `notes`. Unique `(tenant_id,sample_number)`.

### result_templates
`id`; `tenant_id`; `test_id`; `name`; `version`; `is_active`.

### result_template_fields
`id`; `tenant_id`; `template_id`; `field_key`; `label_en`; `label_bn`; `value_type` (numeric/text/qualitative); `unit`; `reference_low NUMERIC`; `reference_high NUMERIC`; `qualitative_options JSONB`; `sort_order`.

### test_results
`id`; `tenant_id`; `order_item_id`; `version INTEGER`; `status` (draft/submitted/verified/published/amended); `entered_by`; `verified_by`; `verified_at`; `published_at`; `created_at`; `amendment_reason`.

### test_result_values
`id`; `tenant_id`; `result_id`; `template_field_id nullable`; `field_label_snapshot`; `value_text`; `value_numeric NUMERIC`; `unit_snapshot`; `reference_low_snapshot NUMERIC`; `reference_high_snapshot NUMERIC`; `flag` (low/normal/high/abnormal/critical/none); `comment`.

### reports
`id`; `tenant_id`; `order_id`; `patient_id`; `report_number`; `version`; `status` (draft/published/amended/retracted); `file_object_key`; `published_at`; `published_by`; `verification_summary`; `created_at`. Unique `(tenant_id,report_number,version)`.

### report_access_tokens
`id`; `tenant_id`; `report_id`; `token_hash`; `expires_at`; `used_at`; `verification_required`; `created_at`. Store token hash only.

## Clinic

### encounters
`id`; `tenant_id`; `branch_id`; `patient_id`; `appointment_id nullable`; `doctor_id`; `encounter_number`; `started_at`; `completed_at`; `chief_complaint`; `history`; `examination`; `assessment`; `plan`; `status`; `created_by`.

### prescriptions
`id`; `tenant_id`; `encounter_id`; `prescription_number`; `instructions`; `created_by`; `created_at`.

### prescription_items
`id`; `tenant_id`; `prescription_id`; `medicine_name`; `dose`; `route`; `frequency`; `duration`; `quantity_text`; `instructions`; `sort_order`. No stock/dispensing relationship in MVP.

## Billing

### invoices
`id`; `tenant_id`; `branch_id`; `patient_id`; `invoice_number`; `source_type`; `source_id`; `issued_at`; `subtotal`; `discount_total`; `tax_total`; `grand_total`; `paid_total`; `due_total` (NUMERIC(12,2)); `status` (draft/issued/partially_paid/paid/void/refunded); `notes`; `created_by`.

### invoice_items
`id`; `tenant_id`; `invoice_id`; `item_type`; `reference_id`; `description_snapshot`; `quantity`; `unit_price`; `discount_amount`; `tax_amount`; `line_total`.

### payments
`id`; `tenant_id`; `branch_id`; `invoice_id`; `payment_number`; `amount NUMERIC(12,2)`; `method` (cash/bank/mobile_financial_service/card_external/other); `reference_note`; `received_at`; `received_by`; `status` (completed/voided/refunded).

### payment_adjustments
`id`; `tenant_id`; `payment_id`; `type` (refund/reversal/correction); `amount`; `reason`; `approved_by`; `created_by`; `created_at`.

## Platform services

### notifications
`id`; `tenant_id nullable`; `recipient_user_id`; `recipient_patient_id`; `channel`; `template_key`; `payload JSONB`; `status`; `provider_message_id`; `sent_at`; `failure_code`; `created_at`.

### notification_templates
`id`; `tenant_id`; `key`; `locale`; `subject`; `body`; `is_active`.

### files
`id`; `tenant_id`; `object_key`; `original_filename`; `mime_type`; `size_bytes`; `checksum`; `uploaded_by`; `created_at`.

### audit_logs
`id`; `tenant_id nullable`; `actor_user_id`; `action`; `resource_type`; `resource_id`; `branch_id`; `ip_address`; `user_agent`; `reason`; `before_data JSONB`; `after_data JSONB`; `created_at`. Redact secrets and unnecessary clinical data.

### tenant_counters
`id`; `tenant_id`; `branch_id`; `counter_type`; `prefix`; `current_value BIGINT`; `reset_period`; `updated_at`. Allocate transactionally; never use MAX(number)+1.

### tenant_settings
`id`; `tenant_id`; `key`; `value JSONB`; `updated_by`; `updated_at`. Validate allowed keys and schemas.

## Required constraints and indexes
- Index tenant FKs and common `(tenant_id,created_at)` access patterns.
- Unique tenant-scoped business numbers.
- Use composite tenant-aware foreign keys/unique keys to prevent cross-tenant references.
- Transactions for order+invoice, payment+balance, appointment booking, verification+publication.
- Validate positive payment amounts and invoice totals.
- Enforce status transitions in domain services.
- Consider PostgreSQL RLS as defense-in-depth; do not rely on it alone.
- Define retention, backup, restore, deletion/anonymization policy with local expert review.
""",
"docs/04_ARCHITECTURE_AND_API.md": """
# Architecture and API Plan

## Repository layout
```text
medicore/
  apps/web/       # Next.js staff app + patient portal
  apps/api/       # NestJS REST API
  packages/ui/    # shared design system
  packages/config/
  packages/types/
  docs/
  prompts/
  infra/docker/
  CLAUDE.md
  README.md
  pnpm-workspace.yaml
```

## Backend modules
Auth, Tenancy, Users, RolesPermissions, Branches, Patients, StaffDoctors, Scheduling, Catalog, Orders, Samples, LabResults, Reports, Encounters, Prescriptions, Billing, Notifications, Files, Analytics, Audit, PlatformAdmin.

Each module owns DTOs, controller, service, data access, tests, and domain rules. Avoid circular dependencies.

## API conventions
- Prefix `/api/v1`; REST JSON; OpenAPI.
- Pagination: `page`, `pageSize`, `sort`, `order`.
- ISO 8601 timestamps.
- Stable error code, safe message, field errors, request ID.
- Idempotency keys for retry-prone operations.
- Never expose stack traces.

Example endpoint groups:
- `POST /auth/login`, `/auth/logout`, `/auth/forgot-password`
- `GET/POST /patients`, `GET/PATCH /patients/:id`
- `GET/POST /appointments`, `PATCH /appointments/:id/status`
- `GET/POST /catalog/tests`, `GET/POST /catalog/packages`
- `POST /orders`, `GET /orders/:id`
- `POST /orders/:id/samples`, `PATCH /samples/:id/status`
- `POST /order-items/:id/results`, `POST /results/:id/submit`
- `POST /results/:id/verify`, `POST /reports/:id/publish`
- `GET /reports`, `GET /reports/:id/download`
- `POST /encounters`, `POST /encounters/:id/prescriptions`
- `POST /invoices`, `POST /invoices/:id/payments`
- `GET /analytics/dashboard`, `GET /analytics/collections`
- `GET /audit-logs`

## Frontend routes
Staff: `/app/dashboard`, `/app/patients`, `/app/patients/new`, `/app/patients/[id]`, `/app/appointments`, `/app/schedule`, `/app/catalog/tests`, `/app/catalog/packages`, `/app/orders`, `/app/orders/[id]`, `/app/lab/samples`, `/app/lab/worklist`, `/app/lab/results/[id]`, `/app/reports`, `/app/consultations`, `/app/consultations/[id]`, `/app/billing/invoices`, `/app/billing/collections`, `/app/staff`, `/app/roles`, `/app/analytics`, `/app/audit`, `/app/settings/*`.
Patient: `/portal/login`, `/portal`, `/portal/appointments`, `/portal/reports`, `/portal/payments`, `/portal/profile`.
Platform: `/platform/tenants`, `/platform/tenants/[id]`.

## Async jobs
BullMQ: PDF generation, notification delivery, token expiry, appointment reminders (if enabled), exports. Jobs must be idempotent and retry-safe. Do not put PHI in job names/logs.

## File storage
Private bucket by default, random object keys, MIME/size validation, optional malware scan, short-lived signed URLs only after authorization. Do not use patient names/phone numbers in object keys.

## Tenant isolation request flow
1. Authenticate user.
2. Resolve active membership and tenant status.
3. Resolve branch scope.
4. Check permission.
5. Query with tenant and branch scope.
6. Enforce tenant-aware DB constraints.
7. Test cross-tenant reads/writes automatically.

## Environments
Docker Compose locally for PostgreSQL/Redis. `.env.example` contains placeholders only. Separate local/test/staging/prod. Production secrets in managed secret store. Automated backups and tested restore.
""",
"docs/05_CLAUDE_CODE_DEVELOPMENT_PLAN.md": """
# Full Development Plan for Claude Code

## Phase 0 — Foundation
- pnpm TypeScript monorepo.
- Next.js app, NestJS API, shared config.
- Docker Compose PostgreSQL/Redis.
- Prisma and migration pipeline.
- ESLint/Prettier, env validation, health endpoint.
- CI: lint, typecheck, tests, build.
Acceptance: clean clone installs, starts, migrates, and runs both apps.

## Phase 1 — Auth, tenancy, RBAC
- Tenant/branch/user/membership/role/permission schema.
- Login/logout, reset, invitation.
- Tenant/branch resolver, permission guards, role presets.
- Platform tenant onboarding minimum.
Tests: cross-tenant access denied; branch restrictions; suspended accounts/tenants denied.
Gate: tenant isolation tests pass.

## Phase 2 — Patients and directory
- Patient CRUD, unique patient number, duplicate suggestions.
- Patient timeline shell.
- Staff, doctor, department profiles.
- Search, pagination, validation, audit.
Acceptance: receptionist can create/search/update patient.

## Phase 3 — Scheduling
- Doctor schedules, blocked time, appointment booking/reschedule/cancel/check-in.
- Calendar and list views.
- Optional patient booking behind tenant setting.
Tests: concurrent booking cannot overbook; timezone boundary tests.

## Phase 4 — Catalog and orders
- Categories, departments, test catalog, packages.
- Order creation with price snapshots and order numbers.
- Linked invoice creation transaction.
Acceptance: catalog edits do not alter historical prices.

## Phase 5 — Samples and lab
- Sample collection/receipt/rejection/recollection.
- Lab queue, result templates, result entry.
- Result versioning and verification.
Acceptance: invalid transitions rejected; edits traceable.

## Phase 6 — Reports and patient portal
- Branded PDF, verification/publication, patient account linking.
- Secure report list/download and amendment.
Tests: patient cannot see another patient's report; unpublished reports blocked; signed URL expires.
Acceptance: full order-to-report-download flow.

## Phase 7 — Billing
- Invoice, items, partial payments, receipt, due report.
- Refund/void permission and audit.
Tests: decimal calculations, reconciliation, idempotency.
Acceptance: balances reconcile.

## Phase 8 — Clinic consultation
- Doctor queue, encounters, notes, prescriptions, PDF.
Acceptance: doctor completes encounter and saves prescription.

## Phase 9 — Dashboard, analytics, settings, audit
- KPIs, reports, tenant settings, staff/roles, audit viewer.
Acceptance: metrics reconcile; exports controlled and audited.

## Phase 10 — Hardening and pilot
- Playwright E2E, accessibility/responsive QA, security/dependency review.
- Rate limiting, backup/restore, monitoring, synthetic load tests.
- UAT and production runbook.
Acceptance: no known critical/high security issue; restore demonstrated; pilot sign-off.

## Work cycle for every phase
1. Read relevant specs and inspect current code.
2. Propose data model/API/UI plan.
3. Get human approval.
4. Implement migration.
5. Implement domain services and tests.
6. Implement API and OpenAPI.
7. Implement UI.
8. Add E2E.
9. Run lint/typecheck/unit/integration/E2E/build.
10. Report changed files, test results, gaps, next phase.

A solo developer with AI assistance should deliver iteratively, not through one giant generation request. Estimate schedule after Phase 0 and Phase 1 are validated.
""",
"docs/06_DOMAIN_RULES_AND_ACCEPTANCE_CRITERIA.md": """
# Domain Rules and Acceptance Criteria

## Patient identity
- Patient number unique within tenant and generated transactionally.
- Phone is searchable but not a guaranteed unique identity.
- Suggest possible duplicates; never auto-merge.
- Portal links require verified ownership or guardian authorization.

## Appointment rules
- Store UTC; display tenant/branch timezone.
- Booking validates schedule, branch, blocks, capacity, and existing appointments in a transaction.
- Reschedule/cancel records actor, timestamp, and reason where required.
- Public booking reveals no private patient/doctor data.

## Test and lab rules
- Order item snapshots test name/code/specimen/price/tax.
- Rejected sample requires reason and next action.
- Results cannot publish before verification.
- Published reports are immutable; amendment creates new version and audit reason.
- Authorize every report download.

## Billing rules
- Decimal types for all monetary amounts.
- Server calculates totals.
- Payment must be positive; overpayment only if configured.
- Partial payments supported.
- Refund/void require permission, reason, audit.
- Linked order/invoice creation should be atomic.

## Clinic rules
- Encounter belongs to one patient and tenant.
- Only authorized clinical staff can view/edit notes.
- Prescription is written instruction, not inventory/dispensing.
- Completed encounter edits require amendment/addendum trail.

## Acceptance tests
1. Tenant A cannot read/write Tenant B patients, orders, invoices, or reports.
2. Branch-limited user cannot access another branch.
3. Catalog price changes do not change old order price.
4. Concurrent booking cannot exceed slot capacity.
5. Unauthorized role cannot verify results.
6. Patient sees only linked patient's published reports.
7. Unpublished report download is denied.
8. Report amendment preserves old version and reason.
9. Partial payment updates due accurately.
10. Refund without permission is denied.
11. Bangla switch translates navigation, forms, statuses, validation.
12. Patient portal works at 360px width without horizontal overflow.
""",
"docs/07_ENV_AND_DEPLOYMENT_CHECKLIST.md": """
# Environment and Deployment Checklist

## Local
- Compatible Node.js LTS and pnpm.
- Docker.
- PostgreSQL and Redis.
- Local S3-compatible storage or mock adapter.
- Create `.env` from `.env.example`.

## Environment variable names (illustrative)
`DATABASE_URL`, `REDIS_URL`, `AUTH_SESSION_SECRET`, `APP_BASE_URL`, `API_BASE_URL`, `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_REGION`, `OBJECT_STORAGE_ACCESS_KEY`, `OBJECT_STORAGE_SECRET_KEY`, `EMAIL_PROVIDER_API_KEY`, `SMS_PROVIDER_API_KEY`, `ERROR_TRACKING_DSN`.

Use placeholders in `.env.example`; never commit real secrets.

## Production checklist
- HTTPS/TLS.
- Managed PostgreSQL, automated backups, point-in-time recovery if available.
- Restore drill completed.
- Redis access restricted.
- Private object storage bucket and short-lived signed URLs.
- Secrets in secret manager.
- Controlled migration release process.
- Rate limiting and brute-force protection.
- Error/uptime monitoring.
- PHI-safe logging reviewed.
- Retention/deletion policy reviewed with local experts.
- Tenant onboarding/offboarding and incident response documented.
- Staging environment uses synthetic data, not production patient data.
""",
"prompts/00_MASTER_BUILD_PROMPT.md": """
# Master Prompt for Claude Code

You are the lead software architect and senior full-stack engineer for MediCore.

Before coding:
1. Read CLAUDE.md, README.md, and every file under docs/.
2. Inspect the repository and report its current state.
3. Summarize product, MVP boundaries, architecture, risks, assumptions.
4. Propose a phased implementation plan with acceptance criteria.
5. Do not generate the whole application in one giant code dump.

Product decisions:
- MediCore; Bangladesh-first diagnostic center + clinic SaaS.
- Cloud-hosted multi-tenant architecture.
- Responsive staff web app and patient portal.
- Bangla + English; BDT; Asia/Dhaka default.
- TypeScript monorepo: Next.js, NestJS modular monolith, PostgreSQL/Prisma, Redis/BullMQ, private S3-compatible storage.

Non-negotiable:
- Tenant isolation and RBAC from the first feature.
- Clinical and financial audit trails.
- Immutable published report versions.
- Decimal-safe billing.
- Server-side validation and authorization.
- No real patient data in fixtures.
- No secrets in source control.
- No scope creep into inpatient, pharmacy inventory, PACS, payroll, or full accounting.

Start with Phase 0 only. First provide the implementation plan and repository structure. Wait for approval before broad architectural changes. Once approved, complete Phase 0, run all checks, and report exact commands/results.
""",
"prompts/01_PHASE_PROMPT_TEMPLATE.md": """
# Phase Implementation Prompt Template

Read CLAUDE.md and the relevant specification sections.

Implement only: [PHASE NAME / NUMBER]

Before coding, list:
- User stories and acceptance criteria.
- Schema changes and migration plan.
- API endpoints and authorization rules.
- UI pages/components and responsive behavior.
- Risks, edge cases, and tests.

Requirements:
- Follow existing architecture.
- Add migrations; never alter schema manually.
- Add server-side validation, authorization, tenant scoping.
- Add audit events for sensitive operations.
- Add English and Bangla strings.
- Add loading, empty, error, and success states.
- Add unit, integration, and E2E tests as appropriate.
- Run lint, typecheck, tests, and build.

At completion report:
1. Implemented features.
2. Files created/changed.
3. Migrations.
4. API routes.
5. Tests and exact results.
6. Tenant-isolation/security checks.
7. Known limitations.
8. Next phase.

Do not silently skip failing tests or claim tests passed unless actually run.
"""
}

for rel, content in files.items():
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(textwrap.dedent(content).strip() + "\n", encoding="utf-8")

zip_path = Path("/mnt/data/MediCore_Claude_Code_Starter.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in root.rglob("*"):
        if path.is_file():
            archive.write(path, path.relative_to(root.parent))

print(f"ZIP created: {zip_path}")
print(f"Included files: {len(files)}")
print(f"ZIP size: {zip_path.stat().st_size:,} bytes")
