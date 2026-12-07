from pathlib import Path
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
import zipfile, json, textwrap, os

base = Path("/mnt/data/medicore_v1")
docs = base / "docs"
docs.mkdir(parents=True, exist_ok=True)

prd = r"""# MediCore v1 — Final MVP Scope & Product Requirements
**Version:** 1.1 · **Date:** 7 December 2026 · **Market:** Bangladesh  
**Product:** Multi-tenant Cloud SaaS for Diagnostic Centers + Clinics  
**Client:** Responsive web application · **Languages:** Bangla + English

> This is a product and engineering specification. It is not a medical-device certification or legal-compliance opinion. All clinical workflows, reference ranges, report formats, retention rules, and legal requirements must be validated with qualified facility professionals and local counsel before production.

## 1. Product definition

MediCore is a cloud-hosted, multi-tenant healthcare operations platform for diagnostic centres and outpatient clinics. It coordinates patient registration, doctor appointments, consultation, diagnostic orders, sample collection, lab processing, result verification, report publication, billing, payment, and patient self-service.

### Product promise
- One patient record across the facility.
- One traceable workflow from booking/order to final report.
- Clear role-based access for reception, doctors, lab, accounts, and management.
- Secure, bilingual patient access to appointments and released reports.
- Organization-level and branch-level visibility without cross-tenant data leakage.

### Primary customer
Independent diagnostic centre or clinic with 1–5 branches, 5–100 staff, outpatient appointments, and in-house or outsourced laboratory services.

### Buyer and users
| Persona | Goals | Main capabilities |
|---|---|---|
| Owner / Director | Revenue, service quality, branch performance | Organization dashboard, reports, users, pricing |
| Organization Admin | Configure and operate facility | Branches, staff, roles, catalogue, settings |
| Branch Manager | Daily branch operations | Queue, orders, collections, cash close |
| Receptionist | Fast and accurate front desk | Patient search/register, appointments, orders, invoices |
| Doctor | Safe and efficient consultation | Queue, patient history, notes, diagnosis, prescription, test order |
| Lab Technician | Traceable sample/result workflow | Worklist, barcode, collection, result entry |
| Lab Reviewer / Pathologist | Quality and authorization | Review, approve, amend, critical-result workflow |
| Accountant / Cashier | Correct collection and reconciliation | Invoices, payments, refunds, daily close |
| Patient | Self-service | Appointments, reports, prescriptions, receipts |
| SaaS Platform Admin | Operate SaaS platform | Tenant lifecycle, plans, subscription status, support |

## 2. MVP boundaries

### Included in v1
1. SaaS tenant onboarding, tenant status, plan entitlements (basic).
2. Organization profile, one or more branches, departments and operating hours.
3. User invitations, memberships, roles, permissions, branch assignment.
4. Secure login, password reset, session revocation, optional/required MFA for privileged roles.
5. Patient registration, patient number, search, duplicate warning, controlled merge.
6. Doctor profiles, specialties, schedules and leave.
7. Appointment booking, check-in, walk-in token, queue status.
8. Basic outpatient encounter: chief complaint, vitals, notes, diagnosis, follow-up.
9. Prescription creation and printable output; clinician must authorize/sign.
10. Test catalogue, parameters, units, reference ranges, packages and branch pricing.
11. Diagnostic order, order items, sample labels/barcodes, collection and rejection workflow.
12. Lab worklist, result entry, technical review, authorized approval and report versioning.
13. PDF report generation, private storage, report release and patient access.
14. Invoice, discounts with approval, partial/full payments, receipts, refund/reversal workflow.
15. Patient portal: appointments, released reports, prescriptions, invoices/receipts, profile.
16. Bangla/English UI and report-template support.
17. Notification abstraction for email/SMS; sensitive result data excluded from message body.
18. Audit events, operational dashboards, exports, backup and monitoring.
19. Basic support/tenant status view for SaaS platform admin.

### Explicitly excluded from v1
- IPD admission, bed/ward management, nursing station, OT, ICU, emergency.
- Full pharmacy inventory, dispensing, procurement and expiry management.
- Full accounting ledger/ERP, payroll, HR attendance.
- Full PACS archive/viewer and DICOM storage.
- Analyzer integrations unless one exact model/protocol is selected and separately validated.
- Insurance/TPA claims and complex corporate billing.
- Native Android/iOS apps.
- Offline-first mode.
- Autonomous AI diagnosis, prescription, result interpretation, or report approval.
- Public search engine indexing of patient data or report URLs.

### Release gates
- MVP feature complete does not mean production ready.
- Production launch requires clinical workflow sign-off, tenant-isolation tests, security review, restore test, data migration reconciliation, UAT and customer contract/privacy review.

## 3. Core workflows and acceptance criteria

### WF-01 Patient registration
1. Receptionist searches by patient number, phone, name or approved identifier.
2. System displays possible matches without exposing unrelated sensitive details.
3. If no match, receptionist creates patient record.
4. System generates tenant-scoped patient number.
5. Consent and communication preferences are recorded where applicable.

**Acceptance:** duplicate warning works; patient number is unique per tenant; user cannot retrieve patients outside authorized tenant/branch; changes are audited.

### WF-02 Appointment and queue
1. Receptionist selects branch, doctor/service, date and available slot.
2. Server rechecks availability in a transaction.
3. Appointment is booked; patient receives optional reminder.
4. At arrival, staff checks patient in and issues queue token.
5. Doctor changes queue state and completes consultation.

**Acceptance:** conflicting bookings cannot be created by concurrent requests; status transitions are validated; queue display does not expose unnecessary patient details.

### WF-03 Consultation and prescription
1. Doctor opens assigned queue item.
2. Doctor reviews patient summary and authorized history.
3. Doctor records encounter, vitals, diagnosis and plan.
4. Doctor may order tests and create prescription.
5. Doctor signs/authorizes encounter and prescription.

**Acceptance:** only authorized clinician can sign; signed note changes require amendment with reason and audit; prescription is never issued by an unauthorized role.

### WF-04 Diagnostic order to report
1. Staff/doctor creates order from active catalogue.
2. Price and test metadata are snapshotted on order item.
3. Sample is collected and barcode/accession assigned.
4. Sample is received, rejected or processed with append-only events.
5. Technician enters result and submits for review.
6. Authorized reviewer approves.
7. Report worker generates a PDF version.
8. Authorized staff releases report; patient can access only their own released report.

**Acceptance:** each status transition is validated; rejected samples require reason; approval is permission-gated; published versions cannot be overwritten; amendment creates a new version; every access and release is audited.

### WF-05 Billing and payment
1. Invoice is created from service/order items.
2. Discount beyond configured threshold requires approval.
3. Cashier records payment with method and reference.
4. Invoice balance is recalculated transactionally.
5. Refund requires permission and reason; accounting correction uses reversal/adjustment, not deletion.

**Acceptance:** duplicate payment retries are idempotent; totals use decimal arithmetic; captured payment cannot be silently deleted; daily close reconciles totals.

### WF-06 Patient portal
1. Patient activates account through verified channel and secure flow.
2. Patient sees only their own linked record(s).
3. Patient views appointments and released reports.
4. Report download uses short-lived signed URL after authorization.

**Acceptance:** changing URL/ID does not expose another patient's data; downloads are logged; unreleased reports are not visible.

## 4. Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| TEN-01 | Tenant creation, activation, suspension, archive | P0 |
| TEN-02 | Tenant plan/feature entitlements | P0 basic |
| ORG-01 | Organization profile and localization settings | P0 |
| ORG-02 | Multi-branch and department configuration | P0 |
| IAM-01 | Secure authentication and session revocation | P0 |
| IAM-02 | RBAC, branch membership, resource checks | P0 |
| PAT-01 | Patient registration, search and unique number | P0 |
| PAT-02 | Duplicate detection and reviewed merge | P0 |
| DOC-01 | Doctor profile, specialty, schedule and leave | P0 |
| APT-01 | Appointment booking and conflict prevention | P0 |
| APT-02 | Check-in and walk-in queue | P0 |
| ENC-01 | Basic encounter, vitals, diagnosis and notes | P0 |
| RX-01 | Prescription and printable output | P0 |
| LIS-01 | Test catalogue, parameters, ranges, packages | P0 |
| LIS-02 | Orders, samples, barcode and status history | P0 |
| LIS-03 | Result entry, review, approval and amendments | P0 |
| REP-01 | PDF report generation and secure release | P0 |
| FIN-01 | Invoice, discount, partial payment, receipt | P0 |
| FIN-02 | Refund/reversal and daily cash close | P0 |
| PORT-01 | Patient portal and own-record authorization | P0 |
| MSG-01 | Email/SMS provider abstraction | P1 |
| AUD-01 | Audit events for sensitive operations | P0 |
| RPT-01 | Operational and financial reports | P0 basic |
| INT-01 | FHIR/HL7/analyzer/PACS integration | P2 |
| INV-01 | Pharmacy/inventory | P2 |

## 5. Non-functional requirements

- Availability target: 99.5% monthly for initial paid release, subject to hosting/SLA.
- API performance target: p95 under 500 ms for common read/write operations at agreed load; PDF/export work is asynchronous.
- Security: OWASP ASVS-informed implementation and independent pre-production review.
- Tenant isolation: enforced in service authorization and PostgreSQL RLS as defense in depth.
- Data: TLS in transit, managed encryption at rest, private file storage.
- Audit: actor, tenant, branch, action, resource, timestamp, request ID, reason where required.
- Recovery proposal: RPO 15 minutes, RTO 4 hours; validate cost and test restoration.
- Localization: Bangla and English; BDT; Asia/Dhaka default; timestamps stored UTC.
- Accessibility: target WCAG 2.2 AA for primary workflows.
- Reliability: idempotent payment/order APIs; durable background queue; retry and dead-letter handling.
- Maintainability: typed contracts, migrations, tests, OpenAPI docs and ADRs.

## 6. Product analytics and success measures

Track:
- Registration completion time.
- Appointment booking time and no-show rate.
- Sample-to-report turnaround time by test category.
- Rejected/recollected sample rate.
- Report amendment rate.
- Payment reconciliation discrepancy.
- Patient portal activation and report retrieval.
- Staff active usage by role.
- Support tickets per tenant and onboarding time.
- Uptime, p95 latency, queue backlog and failed jobs.

Do not claim improved clinical outcomes without a valid study.

## 7. Launch readiness checklist

- [ ] First pilot facility workflow mapped and signed off.
- [ ] All role permissions reviewed by facility.
- [ ] Tenant and branch isolation automated tests pass.
- [ ] Clinical catalogue and reference ranges validated by qualified lab personnel.
- [ ] Report templates approved by facility.
- [ ] Patient portal identity linking tested.
- [ ] Payment idempotency and reconciliation tested.
- [ ] Backup restoration successfully rehearsed.
- [ ] Security review and remediation completed.
- [ ] Privacy notice, data processing terms, consent and retention reviewed by local counsel.
- [ ] Staff training and support escalation documented.
- [ ] Data migration reconciled and signed off.
"""

ux = r"""# MediCore v1 — Detailed UI/UX Page Specification
**Design direction:** Premium, calm healthcare SaaS · **Languages:** Bangla + English

## 1. Design system

### Visual identity
- Product name: MediCore (working name; trademark/domain clearance required).
- Primary: deep teal `#176B87`.
- Secondary: teal `#218C9A`.
- Background: `#F5F7FA`.
- Surface: `#FFFFFF`.
- Text: `#172B3A`; muted text `#617482`.
- Success `#16845B`; warning `#B7791F`; danger `#C33D3D`; info `#2C6EAA`.
- Typography: Inter for Latin; Noto Sans Bengali (or a tested equivalent) for Bangla.
- Icons: Lucide.
- Spacing: 4px base; 8px rhythm.
- Radius: inputs 8px, cards 12px, modal 14px.
- Elevation: subtle borders first; restrained shadows.
- Never rely on color alone for statuses.

### Application shell
Desktop:
- Collapsible left sidebar (240px expanded / 72px collapsed).
- Top bar: branch switcher, global patient search, notifications, help, language switcher, profile.
- Main content max width 1600px; page title, breadcrumb, description, primary action, filters and content.
- Persistent organization/branch context.

Tablet:
- Sidebar becomes collapsible drawer.
- Tables allow horizontal scroll or switch to compact cards.
- Sticky primary action where helpful.

Mobile:
- Patient portal fully responsive.
- Staff workflows optimized for common actions; sidebar becomes drawer/bottom navigation only for high-frequency actions.
- Barcode printing and complex lab review may display a “best on desktop” hint; do not hide safety-critical information.

## 2. Shared component inventory
- AppShell, Sidebar, Topbar, BranchSwitcher, LanguageSwitcher.
- PageHeader, Breadcrumbs, SearchCommand, FilterBar.
- DataTable with server pagination/sort/filter, column visibility, empty/loading/error states.
- StatusBadge, Timeline, AuditDrawer.
- PatientIdentityCard, PatientSearchCombobox.
- AppointmentCalendar, DoctorScheduleGrid, QueueBoard.
- TestPicker, OrderSummary, BarcodeLabelPreview.
- SampleStatusTimeline, ResultEntryGrid, ReferenceRangeHint.
- ReportPreview, ReportVersionHistory, ApprovalPanel.
- InvoiceSummary, PaymentDialog, RefundDialog, ReceiptPreview.
- PermissionGate for presentation only; server remains authoritative.
- ConfirmDialog for irreversible/high-risk actions.
- Toast, inline validation, skeleton, empty states.

## 3. Navigation by role

### Platform Admin
Overview; Organizations; Plans; Subscriptions; Usage; Platform Users; Support; System Health; Audit.

### Organization Admin
Overview; Branches; Departments; Staff & Roles; Patients; Doctors; Appointments; Consultations; Test Catalogue; Lab Orders; Samples; Results; Reports; Billing; Payments; Analytics; Settings.

### Receptionist
Front Desk; Patients; Appointments; Queue; Diagnostic Orders; Invoices; Payments; Receipts.

### Doctor
My Queue; Patients; Encounters; Prescriptions; Test Orders; Schedule.

### Lab Technician
Lab Overview; Sample Collection; Sample Receiving; Worklists; Result Entry; QC (future); Instrument Status (future).

### Lab Reviewer / Pathologist
Review Queue; Critical Results; Approvals; Report Versions; Audit.

### Cashier / Accountant
Invoices; Receive Payment; Refund Requests; Cash Sessions; Daily Close; Financial Reports.

### Patient
Home; Appointments; Reports; Prescriptions; Bills & Receipts; Profile & Consent.

## 4. Page-by-page specification

### A. Authentication
**A01 Sign in**
- Fields: email/phone, password.
- Show/hide password, forgot password, language selector.
- Organization branding after tenant resolution; avoid tenant enumeration.
- States: invalid credentials, locked/rate-limited, MFA required, suspended account.

**A02 MFA**
- TOTP or approved verification challenge.
- Recovery codes and trusted-device policy; no insecure fallback.

**A03 Forgot/reset password**
- Generic response to prevent account enumeration.
- Single-use, expiring reset token.
- Confirm password strength and invalidate sessions after reset.

### B. Platform Admin
**B01 Platform Overview**
- KPI cards: active tenants, trials, suspended, MRR (if billing enabled), usage, incidents.
- Charts: tenant growth and subscription distribution.
- Recent platform events and support alerts.
- No patient-level clinical data.

**B02 Organizations**
- Search/filter by name, status, plan, created date.
- Columns: organization, facility type, branches, plan, status, created.
- Actions: view, suspend/reactivate with reason, open support context.
- Tenant suspension must not delete data.

**B03 Organization Detail**
- Profile, branches, plan, usage, admins, subscription status, audit history.
- Any privileged support access must be explicit, time-bound and audited.

**B04 Plans & Subscriptions**
- Plan entitlements: branches, staff seats, storage, modules.
- Trial dates, renewal status, invoice/payment provider reference.
- Do not let frontend decide entitlements; backend enforces them.

**B05 System Health**
- API status, DB, Redis, worker queue, storage, failed jobs, backup status.
- Restrict operational secrets and patient content.

### C. Organization Admin
**C01 Organization Dashboard**
- Cards: today's patients, appointments, pending samples, reports awaiting approval, collections today.
- Charts: patient volume, revenue trend, test volume.
- Branch filter and date range.
- Every metric links to an authorized filtered list.

**C02 Branches**
- Branch list and branch profile.
- Address, contact, operating hours, holidays, invoice/report branding.
- Branch creation requires permission and plan entitlement.

**C03 Departments**
- Department name/code, branch, service types, active status.
- Department scoping for users and worklists.

**C04 Staff & Roles**
- Staff table: name, role, branches, status, last login.
- Invite, resend invitation, deactivate, revoke sessions.
- Role matrix grouped by Patients, Appointments, Clinical, Lab, Finance, Admin.
- Custom roles optional; predefined role templates required.

**C05 Doctors**
- Profile, specialty, qualifications, registration details verified by facility, branches, schedules.
- Availability calendar, leave and blocked slots.

### D. Reception & Patient
**D01 Front Desk**
- Large patient search at top.
- Quick actions: Register Patient, Book Appointment, Walk-in, New Test Order, Receive Payment.
- Today's queue and pending check-ins.
- Avoid showing unnecessary sensitive clinical details.

**D02 Patient List**
- Search by patient number, phone, name; filters by branch/date.
- Columns: patient number, name, phone (masked by permission), last visit, status.
- Server-side pagination.
- Duplicate candidates displayed as warnings, not auto-merged.

**D03 Register/Edit Patient**
- Required: full name; other required fields configured by facility and lawful purpose.
- Optional: DOB, sex where clinically required, phone, email, address, emergency contact.
- Consent and notification preference.
- Show generated patient number after save.
- Bangla/English names supported; normalize search but preserve original input.

**D04 Patient Profile**
- Identity header, verified contact, consent summary.
- Tabs: Overview, Appointments, Encounters, Orders, Samples, Reports, Prescriptions, Billing, Documents, Audit (permission gated).
- Timeline with timestamps and responsible staff.
- Patient merge action only for authorized admin with reason and confirmation.

**D05 Appointment Calendar**
- Day/week view, doctor and branch filters.
- Slot availability, booking drawer, conflict warning.
- Statuses: requested, booked, checked-in, waiting, in-consultation, completed, cancelled, no-show.
- Do not expose private doctor notes in queue.

**D06 Walk-in Queue**
- Token, patient display name/initials according to privacy setting, doctor/service, wait state.
- Check-in, call next, mark in consultation, complete, cancel with reason.
- Public display mode must be privacy-safe.

### E. Doctor / Clinic
**E01 Doctor Dashboard**
- Today's appointments, waiting patients, follow-ups, recent authorized records.
- Branch selector and schedule.

**E02 Encounter Workspace**
- Patient identity and allergy/important alert section if configured.
- Chief complaint, history, vitals, examination, diagnosis, assessment/plan, follow-up.
- Autosave draft with visible saved state.
- Sign/complete action with confirmation.
- Signed notes are immutable; amendment creates addendum/version with reason.

**E03 Prescription Builder**
- Medicine, strength, dosage, route, frequency, duration, quantity, instructions.
- Validate required fields and display legible print preview.
- Clinician authorization required.
- Medication catalogue may be basic/manual in v1; full pharmacy stock is later.

**E04 Test Order**
- Search test/package, specimen/preparation instructions, priority, clinical note.
- Price preview for authorized role.
- Submit creates order and order-item snapshots.

### F. Laboratory
**F01 Lab Overview**
- Pending collection, received samples, in-progress, awaiting review, critical alerts.
- Filters by branch, department, test, due time.
- No unapproved result visible to patient.

**F02 Sample Collection**
- Order lookup, patient identity check, specimen, barcode/accession, collection time, collector.
- Print label; reprint requires reason/audit.
- Reject/recollect requires reason.

**F03 Sample Receiving**
- Scan barcode or search accession.
- Verify sample/order/patient match.
- Mark received, rejected, recollection requested.
- Append event to sample timeline.

**F04 Lab Worklist**
- Table grouped by department/test/status/priority.
- Assignment and due-time indicators.
- Bulk action limited to safe workflow transitions.

**F05 Result Entry**
- Test parameters, value, unit, reference range, flag, method, comments.
- Display applicable reference range and source/version.
- Validation for numeric/text result types.
- Save draft; submit for review.
- No auto-approval.

**F06 Review & Approval**
- Compare result with reference range and prior result where authorized.
- Review checklist; critical value acknowledgement workflow.
- Reviewer and approver attribution.
- Approval action only for permitted professional role.
- Correction after publication creates new version and reason.

**F07 Report Preview & Release**
- Patient identity, order, result, units, reference range, comments, signatories.
- PDF preview in Bangla/English.
- Approve/release separation if facility policy requires.
- Published version immutable; revoke/supersede with reason.

### G. Billing & Finance
**G01 Invoice**
- Patient, order/service items, quantity, price snapshot, discount, total, due.
- Discount thresholds and approval status.
- Invoice number generated server-side.

**G02 Receive Payment**
- Amount, method, provider/reference, received time, cashier.
- Partial payment support.
- Idempotency key for retries.
- Receipt preview/print.

**G03 Refund**
- Original payment, refundable balance, reason, approver.
- Reversal/adjustment record; no delete.
- Audit and reconciliation.

**G04 Cash Session / Daily Close**
- Opening float, cash received, refunds, expected cash, counted cash, variance.
- Close requires role and variance reason.
- Immutable close record; reopen only through privileged audited workflow.

**G05 Finance Reports**
- Collections by method, outstanding dues, discounts, refunds, branch totals.
- Export permission and audit.
- Reconcile to payment/ledger records.

### H. Patient Portal
**H01 Activation / Login**
- Verified phone/email activation; secure password/MFA options.
- Clear account recovery.
- Avoid exposing whether a patient record exists before verification.

**H02 Patient Home**
- Next appointment, latest released report, outstanding invoice, notices.
- Only linked patient identity.

**H03 Appointments**
- Upcoming/past appointments, cancellation/reschedule rules.
- Booking availability only where facility enables it.

**H04 Reports**
- Released reports only.
- Report date, facility/branch, test/order, version status.
- Download uses short-lived signed URL; access logged.

**H05 Prescriptions**
- Authorized prescriptions, clinician, date, printable view.

**H06 Bills & Receipts**
- Invoice summary, payments, due, receipts.
- Payment gateway integration only after provider approval.

**H07 Profile & Consent**
- Contact and communication preference.
- Consent records and request/contact channel for correction or access requests.
- Patient cannot edit clinician-authored medical record.

## 5. Critical interaction and content rules
- Use Bangla labels and English labels through translation keys; never hardcode UI copy in components.
- Preserve Bangla text and Unicode search.
- Show both localized display date and unambiguous timestamp where clinically important.
- Use BDT formatting and decimal arithmetic.
- Confirm refund, patient merge, report release, report amendment, user suspension and tenant suspension.
- Require a reason for high-impact overrides.
- Use server-side pagination and filtering for all large lists.
- Loading, empty, error, permission denied and offline/network failure states are mandatory.
- Never show sensitive patient data in public queue screens, notification previews or analytics exports by default.

## 6. Prototype acceptance
Create clickable prototype for:
1. Reception: search/register → appointment → diagnostic order → invoice/payment.
2. Lab: collect → receive → result entry → review/approve → release report.
3. Doctor: queue → encounter → prescription/test order.
4. Patient: login → appointment → released report.
5. Admin: tenant/branch/user setup → dashboard.

Each prototype path must include empty, validation, success and failure states.
"""

db = r"""# MediCore v1 — Database Data Dictionary
**Database:** PostgreSQL · **ORM:** Prisma with reviewed SQL migrations  
**Tenancy:** shared database/schema, tenant_id on tenant-owned rows, PostgreSQL RLS defense-in-depth.

## Conventions
- UUID primary keys.
- `tenant_id` is mandatory on tenant-owned records.
- `branch_id` is mandatory where branch ownership applies; nullable only for organization-wide records.
- `created_at`/`updated_at` are `timestamptz` stored in UTC.
- Money uses `numeric(14,2)` and ISO currency code, never float.
- Clinical/report/financial history is versioned or reversed, not silently overwritten/deleted.
- Composite tenant-aware foreign keys should prevent cross-tenant references.
- JSONB is for bounded metadata/forms, not core searchable clinical fields.

## Entity catalogue

### Platform and organization
| Table | Purpose | Key fields | Important constraints/indexes |
|---|---|---|---|
| organizations | SaaS tenant/facility | id, name, slug, facility_type, status, timezone, currency | unique slug; status enum |
| organization_settings | Tenant configuration | tenant_id, locale, report settings, numbering config | unique tenant_id |
| branches | Physical operating locations | id, tenant_id, code, name, address, status | unique (tenant_id, code) |
| departments | Functional departments | id, tenant_id, branch_id, code, name | unique tenant+branch+code |
| plans | SaaS plans | id, code, name, entitlements | unique code |
| subscriptions | Tenant subscription | tenant_id, plan_id, status, period_start/end | index tenant+status |
| usage_records | Metered usage | tenant_id, metric, quantity, period | unique tenant+metric+period |

### Identity and access
| Table | Purpose | Key fields | Important constraints/indexes |
|---|---|---|---|
| users | Global login identity | id, email, phone, password_hash, status, mfa_enabled | normalized unique email/phone policy |
| memberships | User's tenant membership | id, tenant_id, user_id, status | unique (tenant_id,user_id) |
| roles | Tenant/system role definitions | id, tenant_id nullable, code, name | unique tenant+code |
| permissions | Atomic permission catalogue | id, code, description | unique code |
| role_permissions | Role-permission join | tenant_id, role_id, permission_id | unique role+permission |
| membership_branch_roles | Branch role assignment | tenant_id, membership_id, branch_id, role_id | composite FKs; unique tuple |
| user_sessions | Active/revoked sessions | id, user_id, tenant_id, expires_at, revoked_at | index user+expiry |
| mfa_methods | MFA credentials metadata | user_id, type, encrypted_secret/ref | secret encrypted; restricted |

### Patient and clinical
| Table | Purpose | Key fields | Important constraints/indexes |
|---|---|---|---|
| patients | Patient master record | id, tenant_id, patient_number, full_name, DOB, phone | unique tenant+patient_number |
| patient_identifiers | External/local identifiers | tenant_id, patient_id, type, value_hash/value | unique tenant+type+normalized value as policy permits |
| patient_contacts | Contact channels | tenant_id, patient_id, type, value, verified_at | index tenant+normalized value |
| patient_consents | Consent and preferences | tenant_id, patient_id, purpose, status, captured_at | append/version history |
| patient_relationships | Guardian/dependent links | tenant_id, patient_id, related_patient_id, relation | composite tenant FKs |
| patient_documents | Patient file metadata | tenant_id, patient_id, object_key, mime_type | private object key; no public URL |
| doctors | Clinician profile | tenant_id, user_id, display_name, specialty, registration_ref | verify credentials outside system |
| doctor_schedules | Availability | tenant_id, doctor_id, branch_id, weekday, start/end | check valid time range |
| doctor_leaves | Unavailable periods | tenant_id, doctor_id, starts_at, ends_at, reason | overlap checks |
| appointments | Booking and visit slot | tenant_id, branch_id, patient_id, doctor_id, starts/ends, status | index tenant+branch+starts; concurrency-safe booking |
| queue_tickets | Walk-in/arrival queue | tenant_id, branch_id, appointment_id, token, status | unique daily token scope |
| encounters | Clinical visit | tenant_id, patient_id, doctor_id, appointment_id, status | immutable signed state |
| encounter_notes | Note versions/addenda | encounter_id, version, note_type, content, author, signed_at | unique encounter+version |
| vitals | Clinical observations | encounter_id, type, value, unit, measured_at | typed values and units |
| diagnoses | Encounter diagnosis | encounter_id, code_system, code, display, primary_flag | terminology mapping |
| prescriptions | Prescription header | encounter_id, prescriber_id, status, signed_at | only authorized prescriber |
| prescription_items | Prescription lines | prescription_id, medicine_text, strength, dose, route, frequency, duration | immutable after signing; amend via version |

### Diagnostic / LIS
| Table | Purpose | Key fields | Important constraints/indexes |
|---|---|---|---|
| test_categories | Catalogue grouping | tenant_id, code, name | unique tenant+code |
| test_catalog | Test master | tenant_id, code, name, specimen, active | unique tenant+code |
| test_parameters | Result parameter definitions | test_id, code, name, data_type, unit | unique test+code |
| reference_ranges | Contextual range | parameter_id, age/sex context, low/high, unit, effective dates | versioned; clinically approved |
| test_packages | Bundled tests | tenant_id, code, name, price | unique tenant+code |
| test_package_items | Package membership | package_id, test_id, sort_order | unique package+test |
| price_lists | Branch price set | tenant_id, branch_id, effective dates | no overlapping active policy |
| test_prices | Price per test/package | price_list_id, item_type, item_id, amount | numeric; versioned |
| lab_orders | Diagnostic order header | tenant_id, branch_id, patient_id, order_no, status, ordered_at | unique tenant+order_no |
| lab_order_items | Ordered test snapshot | lab_order_id, test_id, code/name/price snapshot, status | composite tenant FK |
| samples | Physical specimen | tenant_id, order_item_id, accession, barcode, specimen, status | unique tenant+accession/barcode |
| sample_events | Chain of custody | sample_id, event_type, actor, occurred_at, reason | append-only |
| lab_worklists | Work assignment | tenant_id, branch_id, department, assigned_to, status | indexed status+due date |
| lab_results | Result version/header | tenant_id, order_item_id, version, status, entered_by, approved_by | unique order_item+version |
| result_observations | Individual result values | result_id, parameter_id, value, unit, flag, range snapshot | typed result and units |
| result_reviews | Review/approval events | result_id, reviewer, decision, reason, occurred_at | append-only |
| critical_result_events | Critical notification/ack | result_id, recipient, notified_at, acknowledged_at | escalation audit |
| report_versions | Published PDF/report metadata | tenant_id, order_id, version, object_key, checksum, status | unique order+version; immutable |

### Finance and governance
| Table | Purpose | Key fields | Important constraints/indexes |
|---|---|---|---|
| invoices | Billing header | tenant_id, branch_id, patient_id, invoice_no, totals, status | unique tenant+invoice_no |
| invoice_items | Billing lines | invoice_id, source ref, description, qty, unit_price, total | snapshot values |
| payments | Payment records | tenant_id, invoice_id, method, amount, status, idempotency_key | unique tenant+idempotency_key |
| payment_allocations | Apply payment to invoice | payment_id, invoice_id, amount | transactional balance checks |
| refunds | Refund/reversal | payment_id, amount, reason, status, approved_by | no silent deletion |
| cash_sessions | Cashier shift close | branch_id, cashier, opening, expected, counted, variance | one open session policy |
| ledger_entries | Financial movement log | tenant_id, account_code, debit, credit, source | append-only; balanced journal rules |
| audit_events | Sensitive activity log | tenant_id, actor, action, resource, reason, request_id | append-only app role; index tenant+time |
| access_events | Sensitive record/file access | tenant_id, actor, resource, purpose, occurred_at | retention policy |
| notification_jobs | Email/SMS task status | tenant_id, channel, template, recipient ref, status | avoid raw sensitive body |
| integration_connections | Provider configuration | tenant_id, provider, encrypted secret ref, status | secret manager/KMS |
| webhook_events | External callback idempotency | provider, event_id, received_at, processed_at | unique provider+event_id |

## Tenant isolation rules
1. Every tenant-owned table has `tenant_id NOT NULL`.
2. Composite foreign keys include tenant_id to prevent cross-tenant relationships.
3. RLS is enabled and forced for tenant-owned tables.
4. API establishes `SET LOCAL app.tenant_id` only after server-side membership validation.
5. Application DB role is not table owner and has no `BYPASSRLS`.
6. Cache keys, queue payloads, object paths and search indexes include tenant scope.
7. Worker revalidates tenant and resource access; never trusts stale job payload alone.
8. Platform support access uses a separate audited, time-limited privilege path.

## Recommended core indexes
- patients `(tenant_id, patient_number)` unique; `(tenant_id, phone_normalized)`; `(tenant_id, full_name)` using suitable text search.
- appointments `(tenant_id, branch_id, starts_at, status)`; `(tenant_id, doctor_id, starts_at)`.
- lab_orders `(tenant_id, branch_id, ordered_at DESC, status)`.
- samples `(tenant_id, barcode)` unique; `(tenant_id, status, created_at)`.
- lab_results `(tenant_id, order_item_id, version)` unique.
- invoices `(tenant_id, branch_id, issued_at DESC, status)`.
- payments `(tenant_id, received_at DESC)`; unique idempotency.
- audit_events `(tenant_id, occurred_at DESC)`.

## Data lifecycle and immutability
- Patient demographic correction: audited update with before/after diff; clinical history remains.
- Patient merge: reviewed operation with source/target mapping and audit.
- Signed clinical note: addendum/version, not silent edit.
- Approved/published result: new result/report version for correction.
- Invoice/payment: reversal/adjustment; no delete after posting.
- Sample events: append-only.
- Consent: retain history of grant/withdrawal.
- File deletion/retention must cover object storage, replicas and backup lifecycle.

## Open schema decisions requiring pilot validation
- Patient identifier format and duplicate matching rules.
- Whether DOB or age is collected and how unknown DOB is represented.
- Branch-specific patient numbering vs organization-wide numbering.
- Test parameter types and reference range contexts.
- Whether a report can combine multiple lab orders.
- Cash session and accounting ledger requirements.
- Data retention period by record category.
- Guardian/dependent access rules.
"""

architecture = r"""# MediCore v1 — Architecture & Engineering Decisions

## 1. Architecture style
Use a modular monolith for the first production release. One API deployment and one worker deployment can share domain modules and contracts. Do not split into microservices until independent scaling/team ownership/compliance needs justify it.

## 2. Technology choices
| Layer | Choice |
|---|---|
| Web frontend | Next.js App Router, React, TypeScript |
| UI | Tailwind CSS, shadcn/ui, Lucide |
| Forms/validation | React Hook Form, Zod |
| Server state | TanStack Query |
| API | NestJS, TypeScript, REST, OpenAPI |
| ORM/migrations | Prisma + reviewed SQL migrations |
| Database | PostgreSQL |
| Cache/queue | Redis + BullMQ |
| Files | Private S3-compatible object storage |
| PDF | Server-side HTML-to-PDF or maintained PDF renderer |
| Testing | Vitest/Jest, Supertest, Playwright |
| Observability | OpenTelemetry, Sentry, structured logs |
| CI/CD | GitHub Actions, Docker |
| Hosting | Managed cloud services with private DB/network |

Pin supported versions during repository initialization; verify current LTS/security status before choosing exact versions.

## 3. Logical architecture
Browser / Patient Portal → Next.js → HTTPS API → WAF/Ingress → NestJS API → domain modules → PostgreSQL / Redis / object storage. Worker consumes durable queue jobs for PDF, notifications, exports and scheduled tasks.

Modules:
- identity-access
- tenancy-organization
- patients
- scheduling
- clinical
- diagnostics-catalog
- laboratory
- reporting
- billing
- patient-portal
- notifications
- audit-compliance
- platform-admin
- integrations (adapter boundary)

Each module owns its application services, domain rules, DTOs, persistence access and tests. Avoid importing another module's internal repository directly; use exported application interfaces/events.

## 4. Authentication and tenant resolution
1. Authenticate identity.
2. User selects or resolves active tenant.
3. Server validates active membership and branch assignment.
4. Build immutable request context: user_id, tenant_id, membership_id, allowed_branch_ids, permissions, request_id.
5. Tenant context is applied inside DB transaction with `SET LOCAL`.
6. RLS provides defense in depth.
7. Resource-level authorization is checked in service layer.
Never accept a tenant_id supplied by browser as authority.

## 5. Data and transaction strategy
- PostgreSQL is source of truth.
- Use transactions for booking, order creation, invoice/payment, approval and report release.
- Use optimistic concurrency/version columns for editable records.
- Use idempotency keys for payment callbacks and retryable create operations.
- Use outbox pattern for reliable domain event → queue dispatch.
- Store PDF and patient documents in private object storage; database stores metadata/checksum/object key.
- Generate signed URLs only after authorization; short expiry.
- Use tenant-aware cache keys and TTL; avoid caching sensitive clinical records unless necessary.

## 6. Workflow state machines
Appointment:
requested → booked → checked_in → waiting → in_consultation → completed
Alternative terminal states: cancelled, no_show.
Only allowed transitions can be performed by authorized roles.

Sample:
pending_collection → collected → received → processing → completed
Alternative: rejected → recollection_requested.
Every transition creates sample_event with actor, time and reason.

Lab result:
draft → submitted → reviewed → approved → published
Correction after publication: new version; prior version becomes superseded, never overwritten.

Invoice:
draft → issued → partially_paid → paid
Alternative: void (controlled); refunds are separate records/reversals.

## 7. Security architecture
- Argon2id password hashing.
- Secure HttpOnly SameSite cookies for browser sessions; CSRF controls.
- MFA required for platform admin and recommended/required for tenant admins.
- RBAC plus branch/resource checks.
- PostgreSQL RLS forced for tenant-owned tables.
- TLS, encryption at rest, KMS/secret manager.
- Private object storage, short-lived signed URLs.
- Rate limits for login, OTP, search and public endpoints.
- Upload validation and malware scanning.
- Audit log with redaction and restricted write privileges.
- Dependency, container, secret and static analysis scanning.
- Independent security review before production.
- No secrets in code, logs, prompts or client bundles.

## 8. Reliability and operations
- API and worker health checks.
- Queue retry with exponential backoff and dead-letter queue.
- Idempotent consumers.
- Database connection pool limits.
- Automated encrypted backups and point-in-time recovery where available.
- Restore drill at least quarterly.
- Initial proposed RPO 15 min / RTO 4 hr; contract only after tested.
- Alert on failed jobs, queue backlog, unusual access, backup failure, storage growth and latency.

## 9. Integrations
Provider interfaces for SMS, email, payments and storage. Later adapter interfaces for FHIR, HL7 v2, ASTM analyzer protocols and DICOM/PACS. Each integration needs tenant-scoped encrypted credentials, webhook signature/replay protection, retries, health status and audit.

## 10. Architecture Decision Records
- ADR-001: Modular monolith for MVP.
- ADR-002: Shared-schema multi-tenancy with tenant_id + RLS defense-in-depth.
- ADR-003: Next.js + NestJS + PostgreSQL.
- ADR-004: Private object storage for reports.
- ADR-005: Durable async workers for PDF/notifications/exports.
- ADR-006: Immutable clinical report versions and financial reversals.
- ADR-007: Bangla/English localization via translation keys.
"""

plan = r"""# MediCore — Claude Code Development Plan

## 0. Mandatory operating rules
You are the senior engineer implementing MediCore v1. Read all docs before changing code. Do not implement the entire product in one prompt or one pass.

Non-negotiable:
1. Follow `docs/PRD.md`, `docs/UI_UX.md`, `docs/DATABASE.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`.
2. Ask before changing product scope or making clinically significant assumptions.
3. Every feature requires tests, authorization checks, audit behavior where relevant, and documentation.
4. Tenant ID is never trusted from browser input.
5. All tenant-owned database tables must be tenant-scoped and RLS-protected.
6. Use reviewed migrations; never edit production DB manually.
7. Use transactions and idempotency for financial/workflow-critical operations.
8. Signed notes and published reports are immutable; corrections create versions/addenda.
9. AI must never autonomously diagnose, prescribe, approve, or publish clinical reports.
10. Never commit secrets, patient data, production dumps or `.env`.
11. Do not report completion unless commands/tests actually pass.
12. Work in small vertical slices; stop after each phase and report.

## 1. Repository structure
```text
medicore/
  apps/
    web/                 # Next.js
    api/                 # NestJS
    worker/              # BullMQ workers
  packages/
    contracts/           # shared API schemas/types
    ui/                  # shared design system if justified
    config/              # lint/tsconfig
  prisma/
    schema.prisma
    migrations/
    seed/
  docs/
    PRD.md
    UI_UX.md
    DATABASE.md
    ARCHITECTURE.md
    SECURITY.md
    API_SPECIFICATION.md
    TEST_PLAN.md
    DEPLOYMENT.md
    OPEN_QUESTIONS.md
    adr/
  infra/
    docker/
    terraform/
  scripts/
  .github/workflows/
  CLAUDE.md
  README.md
```
A monorepo is recommended for shared contracts and coordinated changes. Use pnpm workspaces and Turborepo only if they reduce friction; do not add tooling without need.

## 2. Phase 0 — Repository inspection and decisions
Tasks:
- Inspect current repo; do not overwrite existing work.
- Identify package manager, runtime, versions and deployment target.
- Create/verify docs and ADRs.
- List unresolved questions and assumptions.
- Produce proposed folder structure and dependency list.
Exit criteria: product owner approves technical plan and unresolved high-risk assumptions.

## 3. Phase 1 — Project foundation
Tasks:
- Initialize Next.js, NestJS, worker, TypeScript, lint/format.
- Docker Compose for local PostgreSQL and Redis.
- Environment variable validation; `.env.example` only.
- CI: lint, typecheck, unit test, build.
- Health endpoints and structured logging.
Exit criteria: clean local setup and CI green.

## 4. Phase 2 — Tenancy, identity and authorization
Tasks:
- organizations, branches, users, memberships, roles, permissions, branch-role mapping.
- Secure login/logout, password reset, session rotation/revocation.
- MFA for platform admin; tenant admin policy.
- Tenant/branch context middleware and authorization guards.
- PostgreSQL RLS policies and non-owner app DB role.
- Cross-tenant and cross-branch integration tests.
Exit criteria: automated tests prove Tenant A cannot access Tenant B; branch scope enforced at API and DB.

## 5. Phase 3 — Organization setup and staff
Tasks:
- Organization profile, branches, departments, locale/timezone.
- Staff invitation and role assignment.
- Role-based navigation and settings.
- Audit sensitive configuration changes.
Exit criteria: admin can configure a tenant without database access.

## 6. Phase 4 — Patient management
Tasks:
- Patient create/search/profile.
- Tenant-scoped patient number sequence.
- Duplicate candidate matching; manual reviewed merge only.
- Consent and communication preferences.
- Patient document metadata/private upload.
Exit criteria: receptionist workflow tested; no cross-tenant lookup; PII logs redacted.

## 7. Phase 5 — Doctors, appointments and queue
Tasks:
- Doctor profiles, specialty, branch schedules and leave.
- Appointment booking with transaction-safe conflict prevention.
- Check-in, walk-in token, queue transitions.
- Notifications through provider interface (stub first).
Exit criteria: concurrency tests prove double-booking prevention; queue privacy verified.

## 8. Phase 6 — Consultation and prescription
Tasks:
- Encounter, vitals, diagnosis, notes and follow-up.
- Draft autosave, sign/complete, amendment/addendum.
- Prescription builder and print view.
- Clinician authorization and audit.
Exit criteria: receptionist cannot sign; signed records cannot be silently edited.

## 9. Phase 7 — Diagnostic catalogue and order
Tasks:
- Test categories, tests, parameters, units, ranges, packages and price lists.
- Branch price selection and order-time snapshots.
- Create/cancel orders with reasons.
Exit criteria: catalogue edits do not alter historical orders or invoices.

## 10. Phase 8 — Sample and laboratory workflow
Tasks:
- Accession/barcode creation and label print.
- Collection, receiving, rejection, recollection and event history.
- Worklists, assignment, result draft and typed observations.
- Review, approval, critical-result acknowledgement.
- State machine validation and permissions.
Exit criteria: all transitions tested; unauthorized roles cannot approve; sample history append-only.

## 11. Phase 9 — Report generation and patient portal
Tasks:
- Versioned report model and approved templates.
- Async PDF generation, checksum and private object storage.
- Release workflow and short-lived authorized download.
- Patient activation/linking and own-record access.
Exit criteria: unreleased report inaccessible; IDOR tests pass; report corrections create new versions.

## 12. Phase 10 — Billing and finance
Tasks:
- Invoice and item snapshots.
- Discount policy and approval.
- Payment records, idempotency, partial allocation, receipt.
- Refund/reversal and cash session/day close.
- Financial reconciliation tests.
Exit criteria: duplicate callback cannot double-charge; totals reconcile; posted entries cannot be deleted.

## 13. Phase 11 — Analytics, notifications and exports
Tasks:
- Operational dashboard and approved financial summaries.
- Email/SMS provider adapters.
- Retry/dead-letter queue and delivery status.
- CSV exports with permission and audit.
Exit criteria: metrics reconcile with source data; notification templates avoid sensitive results.

## 14. Phase 12 — Security, QA and launch
Tasks:
- Threat model and OWASP checklist.
- Dependency/container/SAST/secret scans.
- DAST and independent penetration test.
- Load tests and tenant noisy-neighbour tests.
- Backup/restore rehearsal and DR runbook.
- UAT for reception, doctor, lab, cashier, admin and patient.
- Migration rehearsal and reconciliation.
- Privacy/legal/clinical sign-off.
Exit criteria: production launch checklist in PRD fully signed off.

## 15. Required engineering practices
- DTO/schema validation at API boundary.
- No direct ORM model exposure.
- Permission tests for every sensitive endpoint.
- Transaction boundaries documented.
- Audit event on sensitive create/update/view/release/export.
- Outbox pattern for durable queue dispatch.
- Feature flags for unfinished modules.
- Pagination/filtering server-side.
- OpenAPI generated and reviewed.
- Error codes stable and documented.
- Accessibility and Bangla rendering checked in browser tests.

## 16. Definition of a completed task
For every task, report:
- Scope delivered.
- Files created/changed.
- Migration added.
- API/UI changes.
- Authorization and audit behavior.
- Tests executed and actual results.
- Known limitations and open questions.
- Manual verification steps.

## 17. First prompt to Claude Code
```text
Read CLAUDE.md and all documents in docs/. Do not write application features yet.
Inspect the repository and report:
1. Existing files, stack and package manager.
2. Conflicts with the MediCore architecture.
3. Proposed monorepo layout.
4. Exact dependency/version recommendations after checking compatibility.
5. Environment variables needed (names only; no secrets).
6. Local development and CI plan.
7. High-risk open questions.
Then create a phased implementation checklist and stop for approval.
```
"""

security = r"""# MediCore v1 — Security & Privacy Baseline

## Threat model assets
Patient identity and contact details; clinical notes; prescriptions; lab results; report PDFs; invoices/payments; staff credentials; tenant configuration; integration credentials; audit records.

## Main threats
Cross-tenant IDOR; branch privilege escalation; compromised staff account; malicious insider; report URL leakage; insecure object storage; duplicate payment callback; forged webhook; vulnerable dependency; backup exposure; unsafe support impersonation; accidental PHI in logs/notifications.

## Required controls
- Tenant context validated server-side from active membership.
- RLS enabled and forced for all tenant-owned tables.
- Composite tenant foreign keys.
- RBAC + branch + resource authorization.
- MFA for platform admins and tenant admins.
- Secure session cookies, CSRF defense, session revocation.
- Rate limits and anomaly monitoring.
- TLS and encryption at rest; secret manager/KMS.
- Private object storage; short-lived signed URLs.
- Audit events for sensitive read/write/export/release.
- Append-only clinical and financial histories.
- Webhook signature verification, timestamp tolerance and replay protection.
- Upload type/size validation and malware scanning.
- Dependency, container, SAST, DAST and secret scans.
- Redact PII/health data from logs and error traces.
- Encrypted backups, separate credentials, restore drills.
- Incident response and breach assessment procedure.

## Role baseline (illustrative; facility must approve)
| Capability | Reception | Doctor | Lab Tech | Lab Approver | Cashier | Tenant Admin |
|---|---:|---:|---:|---:|---:|---:|
| Register/search patient | Yes | Assigned context | Limited | Limited | Billing context | Yes |
| Book/check-in | Yes | View own queue | No | No | No | Yes |
| Create/sign encounter | No | Yes | No | No | No | Not by default |
| Create diagnostic order | Yes if authorized | Yes | No | No | No | Configurable |
| Collect/receive sample | No | No | Yes | Yes | No | No |
| Enter result | No | No | Yes | Yes | No | No |
| Approve/publish result | No | No | No by default | Yes | No | Not by default |
| Invoice/receive payment | Create invoice if allowed | No | No | No | Yes | Yes |
| Refund | Request only | No | No | No | Policy-based | Approve by policy |
| Manage roles | No | No | No | No | No | Yes |

Never rely on this table alone; enforce explicit permission codes and resource scopes.

## Privacy controls
- Collect minimum necessary data.
- Record purpose/consent where required.
- Secure guardian/dependent relationships.
- Patient portal only shows linked records and released data.
- SMS/email should not include full test results or sensitive details.
- Data access/export/correction request workflow.
- Retention schedule by record type, reviewed under applicable law.
- Vendor agreements and cross-border hosting/transfer review.
- Legal review of Bangladesh Personal Data Protection Act, 2026 and all applicable rules before launch.

## Production security gates
No production launch without independent review, tenant isolation tests, restore drill, incident runbook, approved privacy terms, clinical workflow sign-off and remediation of critical/high vulnerabilities.
"""

api = r"""# MediCore v1 — API Contract Outline

Base URL: `/api/v1`. REST + OpenAPI. Use standard error envelope `{ code, message, requestId, details? }`; never expose stack traces.

## Auth / context
- POST `/auth/login`
- POST `/auth/logout`
- POST `/auth/refresh` (if refresh-token architecture selected)
- POST `/auth/mfa/verify`
- POST `/auth/password/forgot`
- POST `/auth/password/reset`
- GET `/me`
- GET `/context`
- POST `/context/active-branch`

## Organization / users
- GET/POST `/organization`
- GET/POST `/branches`
- GET/POST `/departments`
- GET/POST `/users/invitations`
- GET/PATCH `/memberships/:id`
- GET/POST `/roles`
- GET `/permissions`

## Patients / appointments
- GET/POST `/patients`
- GET `/patients/:id`
- PATCH `/patients/:id`
- POST `/patients/:id/merge-request`
- GET/POST `/doctors`
- GET/POST `/doctors/:id/schedules`
- GET/POST `/appointments`
- PATCH `/appointments/:id/status`
- GET `/queue`
- POST `/queue/:id/transitions`

## Clinical
- POST `/encounters`
- GET `/encounters/:id`
- PATCH `/encounters/:id/draft`
- POST `/encounters/:id/sign`
- POST `/encounters/:id/addenda`
- POST `/prescriptions`
- POST `/prescriptions/:id/sign`

## Laboratory
- GET/POST `/catalog/tests`
- GET/POST `/catalog/packages`
- POST `/lab/orders`
- GET `/lab/orders/:id`
- POST `/lab/orders/:id/samples`
- POST `/lab/samples/:id/events`
- GET `/lab/worklists`
- POST `/lab/results`
- POST `/lab/results/:id/submit-review`
- POST `/lab/results/:id/review`
- POST `/lab/results/:id/approve`
- POST `/lab/reports/:id/release`
- POST `/lab/reports/:id/amend`

## Finance / patient portal
- POST `/billing/invoices`
- GET `/billing/invoices/:id`
- POST `/billing/invoices/:id/payments`
- POST `/billing/payments/:id/refund-requests`
- POST `/billing/refunds/:id/approve`
- POST `/billing/cash-sessions`
- POST `/billing/cash-sessions/:id/close`
- GET `/portal/me`
- GET `/portal/appointments`
- GET `/portal/reports`
- GET `/portal/reports/:id/download`
- GET `/portal/prescriptions`
- GET `/portal/invoices`

## API rules
- All list endpoints support bounded pagination and authorized filters.
- Every endpoint declares permission and branch scope.
- Never accept client-set status for protected state transitions.
- Never accept client-set final price/discount approval/tenant_id.
- Use idempotency key for payment and retry-prone create operations.
- Use optimistic concurrency for drafts and edits.
- Signed URL issuance is an authorization event.
"""

readme = r"""# MediCore v1

MediCore is a bilingual, multi-tenant Cloud SaaS for Diagnostic Centers + Clinics in Bangladesh.

## Product decisions
- Target: Diagnostic Center + Clinic
- Deployment: Cloud SaaS
- Patient access: Responsive Web Application
- Languages: Bangla + English
- Architecture: Modular monolith
- Frontend: Next.js + TypeScript
- Backend: NestJS + TypeScript
- Database: PostgreSQL + Prisma
- Queue/cache: Redis + BullMQ
- Storage: private S3-compatible object storage

## Documentation
- `docs/PRD.md` — final MVP scope and requirements
- `docs/UI_UX.md` — page-by-page UI specification
- `docs/DATABASE.md` — data dictionary
- `docs/ARCHITECTURE.md` — architecture decisions
- `docs/SECURITY.md` — security and privacy baseline
- `docs/API_SPECIFICATION.md` — API outline
- `CLAUDE.md` — Claude Code operating plan

## Important
This is a planning baseline, not a production-ready healthcare system. Validate clinical workflows, legal requirements, security, and customer-specific operations before launch.
"""

claude = r"""# CLAUDE.md — MediCore Project Instructions

You are the senior software architect and implementation engineer for MediCore v1.

Before coding, read:
- docs/PRD.md
- docs/UI_UX.md
- docs/DATABASE.md
- docs/ARCHITECTURE.md
- docs/SECURITY.md
- docs/API_SPECIFICATION.md
- docs/DEVELOPMENT_PLAN.md

## Product decisions
Diagnostic Center + Clinic; Cloud SaaS; responsive patient web portal; Bangla + English; Bangladesh-first; modular monolith.

## Mandatory rules
1. Do not implement the whole system in one pass.
2. Start by inspecting the repository and report findings.
3. Do not overwrite existing work without approval.
4. Use Next.js/React/TypeScript frontend and NestJS/TypeScript backend.
5. Use PostgreSQL, Prisma migrations, Redis/BullMQ and private object storage.
6. Enforce tenant and branch authorization server-side.
7. Tenant ID from the client is never trusted.
8. Enable/force RLS on every tenant-owned table; use a non-owner app DB role without BYPASSRLS.
9. Use composite tenant-aware foreign keys wherever possible.
10. All sensitive actions require authorization and audit.
11. Use transactions and idempotency for bookings, orders and payments.
12. Published clinical reports and signed notes are immutable; corrections create versions/addenda.
13. Financial corrections use reversal/adjustment, never silent deletion.
14. No AI autonomous diagnosis, prescribing, result approval or report publication.
15. No secrets or real patient data in source control, logs, prompts or fixtures.
16. Every feature requires unit/integration/E2E tests appropriate to risk.
17. Use Bangla/English translation keys; do not hardcode UI labels.
18. Do not claim tests passed unless actually executed.
19. If a requirement is clinically significant or ambiguous, create an open question and stop for product-owner/clinical review.
20. Work phase-by-phase and stop at each phase gate.

## Required workflow for each task
- State scope and assumptions.
- Identify affected modules, tables, APIs and screens.
- Implement the smallest vertical slice.
- Add migration and seed changes if needed.
- Add authorization and audit behavior.
- Add tests including negative/tenant isolation tests.
- Run lint, typecheck, tests and build.
- Report actual results, files changed, migration, limitations and next step.
- Do not expand scope without approval.

## First action
Read the documentation and inspect the repository. Do not code features yet. Return repository assessment, proposed implementation order, exact compatibility/version questions, risks and unresolved product decisions. Wait for approval.
"""

files = {
    docs/"PRD.md": prd,
    docs/"UI_UX.md": ux,
    docs/"DATABASE.md": db,
    docs/"ARCHITECTURE.md": architecture,
    docs/"SECURITY.md": security,
    docs/"API_SPECIFICATION.md": api,
    docs/"DEVELOPMENT_PLAN.md": plan,
    Path("README.md"): readme,
    Path("CLAUDE.md"): claude,
}
for rel, data in files.items():
    p = (base / rel) if not str(rel).startswith("/") else rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(data.strip()+"\n", encoding="utf-8")

# Create detailed spreadsheet data dictionary.
wb = Workbook()
ws = wb.active
ws.title = "Data Dictionary"
headers = ["Domain", "Table", "Purpose", "Column", "Type", "Required", "Key / Constraint", "Notes"]
ws.append(headers)
rows = [
("Platform","organizations","SaaS tenant","id","UUID","Yes","PK","Tenant identifier"),
("Platform","organizations","SaaS tenant","name","VARCHAR(200)","Yes","","Legal/display name"),
("Platform","organizations","SaaS tenant","slug","VARCHAR(100)","Yes","UNIQUE","URL-safe identifier"),
("Platform","organizations","SaaS tenant","facility_type","ENUM","Yes","CHECK","diagnostic_center/clinic/hospital/lab/imaging_center"),
("Platform","organizations","SaaS tenant","status","ENUM","Yes","CHECK","trial/active/suspended/archived"),
("Platform","organizations","SaaS tenant","timezone","VARCHAR(64)","Yes","DEFAULT Asia/Dhaka","Display timezone; store timestamps UTC"),
("Platform","branches","Branch","id","UUID","Yes","PK",""),
("Platform","branches","Branch","tenant_id","UUID","Yes","FK organizations","RLS tenant scope"),
("Platform","branches","Branch","code","VARCHAR(40)","Yes","UNIQUE tenant+code","Branch code"),
("Platform","branches","Branch","name","VARCHAR(200)","Yes","",""),
("Identity","users","Global login identity","id","UUID","Yes","PK",""),
("Identity","users","Global login identity","email","CITEXT","Conditional","UNIQUE when present","Normalize and verify"),
("Identity","users","Global login identity","phone","VARCHAR(32)","Conditional","Policy unique when verified","Normalize E.164 where possible"),
("Identity","users","Global login identity","password_hash","TEXT","Conditional","","Argon2id; never plaintext"),
("Identity","memberships","Tenant membership","tenant_id","UUID","Yes","FK organizations",""),
("Identity","memberships","Tenant membership","user_id","UUID","Yes","FK users; UNIQUE tenant+user",""),
("Identity","membership_branch_roles","Branch role","branch_id","UUID","Yes","Composite FK tenant+branch",""),
("Identity","membership_branch_roles","Branch role","role_id","UUID","Yes","FK roles",""),
("Patient","patients","Patient master","id","UUID","Yes","PK",""),
("Patient","patients","Patient master","tenant_id","UUID","Yes","FK organizations; RLS",""),
("Patient","patients","Patient master","patient_number","VARCHAR(40)","Yes","UNIQUE tenant+patient_number","Generated server-side"),
("Patient","patients","Patient master","full_name","VARCHAR(200)","Yes","","Unicode/Bangla supported"),
("Patient","patients","Patient master","date_of_birth","DATE","No","","Do not infer if unknown"),
("Patient","patients","Patient master","phone","VARCHAR(32)","No","Index tenant+normalized phone","Restrict display by permission"),
("Clinical","doctors","Doctor profile","tenant_id","UUID","Yes","RLS + composite FK",""),
("Clinical","doctors","Doctor profile","user_id","UUID","No","FK users","Optional linked login"),
("Clinical","doctors","Doctor profile","registration_reference","VARCHAR(100)","No","","Facility verifies credentials"),
("Scheduling","appointments","Appointment","tenant_id","UUID","Yes","RLS",""),
("Scheduling","appointments","Appointment","branch_id","UUID","Yes","Composite FK tenant+branch",""),
("Scheduling","appointments","Appointment","patient_id","UUID","Yes","Composite FK tenant+patient",""),
("Scheduling","appointments","Appointment","doctor_id","UUID","Yes","Composite FK tenant+doctor",""),
("Scheduling","appointments","Appointment","starts_at","TIMESTAMPTZ","Yes","Index tenant+doctor+starts","UTC"),
("Scheduling","appointments","Appointment","ends_at","TIMESTAMPTZ","Yes","CHECK ends_at > starts_at","Prevent overlap transactionally"),
("Clinical","encounters","Clinical visit","patient_id","UUID","Yes","Composite FK tenant+patient",""),
("Clinical","encounters","Clinical visit","doctor_id","UUID","Yes","Composite FK tenant+doctor",""),
("Clinical","encounter_notes","Note version","version_number","INT","Yes","UNIQUE encounter+version","Signed note amended via addendum"),
("Clinical","prescriptions","Prescription","signed_at","TIMESTAMPTZ","No","","Only authorized clinician signs"),
("Diagnostics","test_catalog","Test catalogue","code","VARCHAR(60)","Yes","UNIQUE tenant+code",""),
("Diagnostics","test_catalog","Test catalogue","default_price","NUMERIC(14,2)","Yes","CHECK >= 0","Never float"),
("Diagnostics","test_parameters","Test parameter","data_type","ENUM","Yes","CHECK","numeric/text/boolean/choice"),
("Diagnostics","reference_ranges","Reference range","effective_from","DATE","Yes","","Versioned and clinically approved"),
("Diagnostics","lab_orders","Order header","order_number","VARCHAR(50)","Yes","UNIQUE tenant+order_number",""),
("Diagnostics","lab_order_items","Order item","price_snapshot","NUMERIC(14,2)","Yes","CHECK >= 0","Snapshot at order time"),
("Diagnostics","samples","Specimen","barcode_value","VARCHAR(100)","Yes","UNIQUE tenant+barcode",""),
("Diagnostics","sample_events","Chain of custody","occurred_at","TIMESTAMPTZ","Yes","Append-only","Actor, event, reason"),
("Diagnostics","lab_results","Result version","version_number","INT","Yes","UNIQUE tenant+order_item+version",""),
("Diagnostics","result_observations","Result value","value_numeric","NUMERIC","Conditional","","Typed values; units explicit"),
("Diagnostics","result_observations","Result value","unit_code","VARCHAR(40)","No","","Preserve source unit"),
("Diagnostics","report_versions","Report PDF","object_key","TEXT","Yes","Private storage","Never public bucket"),
("Finance","invoices","Invoice","invoice_number","VARCHAR(50)","Yes","UNIQUE tenant+invoice_number","Server generated"),
("Finance","invoices","Invoice","grand_total","NUMERIC(14,2)","Yes","","Calculated server-side"),
("Finance","payments","Payment","amount","NUMERIC(14,2)","Yes","CHECK > 0",""),
("Finance","payments","Payment","idempotency_key","VARCHAR(120)","Yes","UNIQUE tenant+idempotency_key","Retry safe"),
("Finance","refunds","Refund","reason","TEXT","Yes","","Approval policy"),
("Governance","audit_events","Audit","action","VARCHAR(100)","Yes","","Sensitive action"),
("Governance","audit_events","Audit","occurred_at","TIMESTAMPTZ","Yes","Index tenant+time","Append-only app behavior"),
("Governance","notification_jobs","Notification","status","ENUM","Yes","CHECK","queued/sent/failed/dead_letter"),
]
for r in rows:
    ws.append(r)
ws.freeze_panes = "A2"
ws.auto_filter.ref = ws.dimensions
for cell in ws[1]:
    cell.font = Font(bold=True, color="FFFFFF")
    cell.fill = PatternFill("solid", fgColor="176B87")
    cell.alignment = Alignment(wrap_text=True, vertical="center")
for row in ws.iter_rows(min_row=2):
    for cell in row:
        cell.alignment = Alignment(wrap_text=True, vertical="top")
for col, width in enumerate([18,28,24,24,20,14,34,46], start=1):
    ws.column_dimensions[get_column_letter(col)].width = width
ws.row_dimensions[1].height = 28

ws2 = wb.create_sheet("Enum & Status")
ws2.append(["Entity", "Field", "Allowed values / rule", "Notes"])
enum_rows = [
("organizations","facility_type","diagnostic_center | clinic | hospital | lab | imaging_center","v1 target is diagnostic_center + clinic"),
("organizations","status","trial | active | suspended | archived","Suspension is not deletion"),
("appointments","status","requested | booked | checked_in | waiting | in_consultation | completed | cancelled | no_show","Validate state transitions"),
("samples","status","pending_collection | collected | received | rejected | processing | completed","Events are append-only"),
("lab_results","status","draft | submitted | reviewed | approved | published | superseded","Published correction creates new version"),
("invoices","status","draft | issued | partially_paid | paid | void | refunded","No silent deletion after posting"),
("payments","method","cash | bank | card_gateway | mobile_financial_service | other","Provider integration requires contract"),
("payments","status","pending | captured | failed | reversed","Use idempotency key"),
("prescriptions","status","draft | signed | cancelled | superseded","Clinician authorization"),
]
for r in enum_rows: ws2.append(r)
for c in ws2[1]:
    c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="176B87")
for col, width in enumerate([24,24,75,48], start=1):
    ws2.column_dimensions[get_column_letter(col)].width = width
for row in ws2.iter_rows():
    for c in row: c.alignment = Alignment(wrap_text=True, vertical="top")
ws2.freeze_panes = "A2"
xlsx_path = base / "MediCore_Data_Dictionary.xlsx"
wb.save(xlsx_path)

# Create formatted DOCX master document from key specs, concise but complete.
doc = Document()
sec = doc.sections[0]
sec.top_margin = Inches(0.65); sec.bottom_margin = Inches(0.65)
sec.left_margin = Inches(0.75); sec.right_margin = Inches(0.75)
styles = doc.styles
styles["Normal"].font.name = "Aptos"; styles["Normal"].font.size = Pt(9)
for name, size, color in [("Title",27,RGBColor(23,73,91)),("Heading 1",18,RGBColor(23,73,91)),("Heading 2",13,RGBColor(28,111,130)),("Heading 3",10,RGBColor(40,90,105))]:
    st=styles[name]; st.font.name="Aptos Display"; st.font.size=Pt(size); st.font.bold=True; st.font.color.rgb=color

def add_md_text(par, text):
    parts=text.split("**")
    for j, part in enumerate(parts):
        rr=par.add_run(part)
        if j%2: rr.bold=True

def add_md_to_doc(text):
    lines=text.splitlines(); idx=0
    while idx<len(lines):
        line=lines[idx].rstrip()
        if not line: idx+=1; continue
        if line.startswith("```"):
            idx+=1; code=[]
            while idx<len(lines) and not lines[idx].startswith("```"):
                code.append(lines[idx]); idx+=1
            p=doc.add_paragraph()
            p.paragraph_format.left_indent=Inches(.18)
            r=p.add_run("\n".join(code)); r.font.name="Consolas"; r.font.size=Pt(7)
            idx+=1; continue
        if line.startswith("|"):
            tbl=[]
            while idx<len(lines) and lines[idx].startswith("|"):
                tbl.append(lines[idx]); idx+=1
            parsed=[]
            for ln in tbl:
                cells=[x.strip() for x in ln.strip("|").split("|")]
                if all(set(x)<=set("-: ") for x in cells): continue
                parsed.append(cells)
            if parsed:
                n=max(map(len,parsed)); t=doc.add_table(rows=0,cols=n); t.style="Light Shading Accent 1"; t.alignment=WD_TABLE_ALIGNMENT.CENTER
                for ri, rrw in enumerate(parsed):
                    cells=t.add_row().cells
                    for ci in range(n):
                        cells[ci].text=rrw[ci] if ci<len(rrw) else ""
                        cells[ci].vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
                        if ri==0:
                            tcPr=cells[ci]._tc.get_or_add_tcPr(); shd=OxmlElement("w:shd"); shd.set(qn("w:fill"),"DCEEF2"); tcPr.append(shd)
                            for run in cells[ci].paragraphs[0].runs: run.bold=True
                doc.add_paragraph()
            continue
        if line.startswith("# "):
            doc.add_heading(line[2:], level=1); idx+=1; continue
        if line.startswith("## "):
            doc.add_heading(line[3:], level=2); idx+=1; continue
        if line.startswith("### "):
            doc.add_heading(line[4:], level=3); idx+=1; continue
        if line.startswith("> "):
            p=doc.add_paragraph(style="Quote"); add_md_text(p,line[2:]); idx+=1; continue
        if line.startswith("- "):
            p=doc.add_paragraph(style="List Bullet"); add_md_text(p,line[2:]); idx+=1; continue
        if line.startswith("---"):
            idx+=1; continue
        p=doc.add_paragraph(); add_md_text(p,line.replace("`","")); p.paragraph_format.space_after=Pt(3)
        idx+=1

title=doc.add_paragraph(style="Title"); title.alignment=WD_ALIGN_PARAGRAPH.CENTER; title.add_run("MediCore v1")
sub=doc.add_paragraph(); sub.alignment=WD_ALIGN_PARAGRAPH.CENTER
r=sub.add_run("Final MVP Scope · UI/UX Specification · Database · Architecture · Claude Code Plan"); r.bold=True; r.font.size=Pt(11); r.font.color.rgb=RGBColor(28,111,130)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
p.add_run("Diagnostic Center + Clinic  |  Cloud SaaS  |  Responsive Web  |  Bangla + English").italic=True
doc.add_page_break()
for section_text in [prd, ux, db, architecture, security, api, plan]:
    add_md_to_doc(section_text)
    doc.add_page_break()

for s in doc.sections:
    h=s.header.paragraphs[0]; h.text="MEDICORE v1  |  PRODUCT & ENGINEERING SPECIFICATION"; h.alignment=WD_ALIGN_PARAGRAPH.RIGHT
    for rr in h.runs: rr.font.size=Pt(7); rr.font.color.rgb=RGBColor(110,125,135)
    f=s.footer.paragraphs[0]; f.alignment=WD_ALIGN_PARAGRAPH.CENTER
    rr=f.add_run("Draft v1.1 · Validate clinical, legal and security requirements before production"); rr.font.size=Pt(7); rr.font.color.rgb=RGBColor(120,130,140)

docx_path = base / "MediCore_v1_Complete_Specification.docx"
doc.save(docx_path)

# Bundle all docs and spreadsheet.
zip_path = Path("/mnt/data/MediCore_v1_Claude_Code_Starter_Pack.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for p in base.rglob("*"):
        if p.is_file():
            z.write(p, p.relative_to(base.parent))

print("Created MediCore v1 specification pack:")
for p in [docx_path, xlsx_path, zip_path, docs/"PRD.md", docs/"UI_UX.md", docs/"DATABASE.md", base/"CLAUDE.md"]:
    print(f"- {p} ({p.stat().st_size:,} bytes)")
