# MediCore — Healthcare Management SaaS
## Product Blueprint, PRD, Architecture, Database, Security & Delivery Plan
**Version:** 1.0 Draft  
**Date:** 7 December 2026  
**Product type:** Multi-tenant B2B SaaS  
**Initial market:** Bangladesh  
**Working name:** MediCore (subject to trademark and domain clearance)

> This is an implementation blueprint, not a certification of clinical, legal, or regulatory compliance. Before production use, validate workflows with licensed healthcare professionals, facility operators, local counsel, and relevant regulators.

---

# 1. Executive Summary

MediCore is a configurable, multi-tenant healthcare operations platform for diagnostic centres, clinics, doctor chambers, pathology laboratories, imaging centres, and (in later phases) hospitals.

The product connects patient registration, appointments, doctor consultation, diagnostic orders, sample collection, laboratory processing, result verification, report publishing, billing, payment collection, inventory, and management reporting.

**Initial wedge:** Diagnostic centres and multi-doctor clinics.  
**MVP priority:** Patient registration, appointments/queues, test catalogue and orders, sample tracking, result entry/review/approval, PDF reports, billing/payments, patient portal, staff roles, branch support, and audit logs.  
**Later expansion:** Pharmacy, IPD/wards/beds, nursing, OT, emergency, PACS, analyzer integrations, procurement, HR/payroll, insurance, and enterprise analytics.

## Product vision
One secure operating platform that connects the front desk, clinicians, laboratory, radiology, finance, management, and patients—while preserving clinical accountability and privacy.

## Product principles
1. Patient safety before automation.
2. Privacy and tenant isolation by design.
3. Every clinically significant change is attributable and auditable.
4. Human approval for clinical results and decisions.
5. Bangladesh-first workflows: Bangla/English, BDT, local date/time, local payment and notification providers.
6. Modular implementation; avoid premature microservices.
7. Reliable operation under intermittent connectivity.
8. Data portability and standards-based integrations.

---

# 2. Problem & Opportunity Analysis

## Problems to validate with real facilities
- Patient records are fragmented across paper, spreadsheets, and disconnected systems.
- Reception queues and doctor serials are difficult to coordinate.
- Test orders, sample labels, and sample status are not always traceable end-to-end.
- Report preparation, correction, approval, and delivery can be slow.
- Owners lack consolidated visibility into revenue, discounts, dues, referrals, and branch performance.
- Doctor revenue-share and referral commission calculations may be manual.
- Patients repeatedly visit facilities to collect reports.
- Existing systems may have difficult interfaces, limited integrations, weak patient portals, or insufficient support.

These are hypotheses to validate, not universal claims about every facility.

## Target customer segments
| Segment | Buyer | Daily users | Initial priority |
|---|---|---|---|
| Small diagnostic centre | Owner / director | Reception, lab, accounts | Very high |
| Multi-doctor clinic | Owner / clinic manager | Reception, doctors, assistants | Very high |
| Pathology laboratory | Lab director | Technicians, reviewers | High |
| Imaging centre | Owner / radiology lead | Radiographers, radiologists | Medium |
| Private hospital | CEO / administrator | Multiple departments | Later |
| Hospital network | Group IT / operations | Branch and central teams | Later |

## Jobs to be done
- Register a patient once and retrieve their record accurately.
- Book and manage doctor appointments and walk-in queues.
- Place a test order and know exactly where each sample is.
- Enter, verify, approve, and safely publish a report.
- Collect payments, manage dues, refunds, and discounts.
- Give patients secure access to their own reports.
- See accurate branch and organization-level operational/financial reports.

## Differentiation hypotheses
- Fast, Bangla-first front desk workflows.
- Strong sample-to-report traceability.
- Clear report versioning and approval controls.
- Easy migration from spreadsheets or legacy software.
- Responsive local onboarding, training, and support.
- Optional offline-capable branch workflow in a later phase.
- Transparent per-branch pricing and modular plans.

---

# 3. Competitive Research & Reference Products

Research snapshot: 7 December 2026. Features and prices change; verify directly before sales decisions.

| Product / reference | Publicly described focus | What to study |
|---|---|---|
| MedAssist (Bangladesh) | Doctor PMS and hospital management | Bangla/English, OPD, beds, lab, pharmacy |
| DT Medix (Bangladesh) | Diagnostic/pathology workflows | Barcode, sample tracking, result flags, branch operations |
| ChamberBD Clinic | Clinic workflow | Multi-doctor queues, e-prescription, revenue share |
| EMSL Diagnostic | Diagnostic operations | LIS, RIS, PACS, analyzer connectivity |
| Medico (Bangladesh) | Hospital/diagnostic | Billing, reports, inventory, pricing model |
| MediSpa / Impose Tech | Hospital and diagnostic operations | Offline/on-premise deployment, local support |
| OpenMRS | Open-source EMR | Clinical records, extensibility, APIs |
| Bahmni | Open-source hospital distribution | Integration patterns across EMR, lab, ERP |
| OpenELIS Global | Laboratory information system | Lab workflow concepts |
| dcm4che | DICOM toolkit | Imaging interoperability |

Reference links:
- https://www.med.com.bd/en
- https://datatechbd.com/products/dt-medix
- https://clinic.chamberbd.com/
- https://emslbd.com/diagnostic-center-software-bangladesh
- https://exploreit.com.bd/en/products/hospital-diagnostic-clinic-software
- https://imposetechltd.com/
- https://openmrs.org/
- https://www.bahmni.org/
- https://www.openelis-global.org/
- https://www.dcm4che.org/

**Competitive strategy:** Do not attempt to win by matching every feature on day one. Win one customer segment with a demonstrably faster and safer workflow, then expand.

---

# 4. Product Scope & Release Strategy

## MVP — Release 1
1. SaaS tenant onboarding and subscription status.
2. Organization, branch, department setup.
3. Authentication, user invitations, RBAC, branch scoping.
4. Patient registration, search, duplicate detection, identifiers.
5. Doctor directory, schedules, appointment booking, walk-in queue.
6. Test catalogue, packages, pricing, test orders.
7. Sample collection, barcode labels, sample status tracking.
8. Result entry, reference ranges, abnormal flags, review and approval.
9. Report templates, PDF generation, versioning, secure patient delivery.
10. Invoice, invoice items, discounts, partial payments, dues, receipts, refunds.
11. Patient portal with appointment and report access.
12. Notifications (email/SMS provider abstraction).
13. Audit logs, operational reports, backup and monitoring.

## Release 2 — Clinic & hospital expansion
- Consultation/encounter records
- Diagnosis and clinical notes
- E-prescription
- Pharmacy and batch/expiry inventory
- Radiology orders and reports (RIS)
- IPD admission, wards, beds, discharge
- Nursing notes and medication administration
- HR, attendance and payroll
- Corporate clients and referral/doctor share calculations

## Release 3 — Enterprise
- PACS and DICOMweb
- Analyzer interfaces (ASTM / HL7 v2; vendor-specific adapters)
- FHIR API and external integrations
- Multiple branches and consolidated analytics
- Procurement and vendor management
- Insurance/TPA workflows
- Advanced accounting
- Offline-capable branch mode
- AI-assisted administrative summaries (not autonomous diagnosis or report approval)

## Explicitly out of MVP
- Autonomous diagnosis or treatment recommendations
- AI-generated final lab results
- Full PACS viewer and image archive
- Full accounting/ERP replacement
- National health exchange integration without authorization
- Unvalidated analyzer integrations
- Complex inpatient/OT/emergency workflows

---

# 5. Functional Requirements

Priority key: P0 = required for MVP; P1 = important next; P2 = later.

## 5.1 SaaS platform administration
| ID | Requirement | Priority |
|---|---|---|
| SAAS-01 | Create, suspend, activate, and archive tenants | P0 |
| SAAS-02 | Configure plan, trial, subscription, branch/user limits | P0 |
| SAAS-03 | View tenant usage and subscription status | P0 |
| SAAS-04 | Platform admin actions must be audited | P0 |
| SAAS-05 | Support tickets and tenant announcements | P1 |
| SAAS-06 | Usage-based billing and metering | P2 |

## 5.2 Organization and branch
- Organization profile, legal name, facility type, logo, address, contact details.
- Branches, departments, service counters, working hours, holidays.
- Configurable timezone (default Asia/Dhaka), currency (BDT), language (Bangla/English).
- Branch-specific test prices, invoice sequences, report headers, and receipt settings.
- Tenant-specific retention and export configuration, subject to law and contract.

## 5.3 Identity and access
- Secure login, password reset, optional MFA.
- Invite users; deactivate users; revoke sessions.
- Roles and permissions; branch-level membership.
- Users may hold different roles at different branches.
- Enforce least privilege and deny by default.
- No authorization based only on frontend visibility.

## 5.4 Patient management
- Generate tenant-scoped patient number; optional national/other identifiers only when lawful and necessary.
- Store name, DOB/age (avoid storing redundant derived values), sex where clinically required, contact, address, emergency contact.
- Patient merge workflow with reason, approvals, and audit trail.
- Duplicate detection by configurable matching rules; never auto-merge without review.
- Record consent, guardian/representative where applicable, communication preferences.
- Patient timeline: appointments, encounters, orders, reports, invoices, payments.
- Restrict sensitive notes and documents by permission.

## 5.5 Appointment and queue
- Doctor schedules, service duration, availability, leave, holidays.
- Booking channels: receptionist, authorized staff, patient portal.
- Walk-in token and queue board.
- States: requested, booked, checked-in, waiting, in-consultation, completed, cancelled, no-show.
- Prevent conflicting bookings using transaction-safe checks.
- Queue display must not expose unnecessary patient details.
- Reminder notifications must respect consent and contact preferences.

## 5.6 Doctor and consultation (MVP-lite / Release 2)
- Doctor profile, qualifications, specialty, registration details (verified by facility).
- Schedule and branch association.
- Encounter note, vitals, diagnosis, plan, follow-up.
- Prescription with medicine, strength, dose, route, frequency, duration, instructions.
- Clinical note amendments are versioned and attributed.
- Prescriptions are signed/approved by the responsible clinician.
- No AI auto-prescribing.

## 5.7 Diagnostic catalogue and orders
- Test categories, test definitions, specimen type, preparation instructions.
- Parameters/analytes, units, reference ranges, age/sex-specific ranges where configured and clinically approved.
- Test packages, price lists, branch-specific prices.
- Order creation from reception or clinician.
- Order status and cancellation with reason.
- Snapshot test name, code, price, and applicable metadata on the order so later catalogue edits do not rewrite history.

## 5.8 Sample and laboratory workflow
- Sample accession number, barcode, sample type, collection time, collector, location.
- Collection, received, rejected, recollection requested, processing, completed.
- Rejection reason and recollection traceability.
- Aliquot/container support when needed.
- Worklists by department, machine, priority, and due time.
- Manual result entry with validation and units.
- Analyzer result ingestion only through validated device adapters.
- Result flags based on approved reference ranges; flag is not a diagnosis.
- Critical result escalation and acknowledgement workflow configured by the facility.
- Technical review and authorized final approval.
- Amendments create new result/report versions with reason; never silently overwrite.
- QC records and instrument maintenance can be Release 2 if validated with the lab.

## 5.9 Report generation and delivery
- Tenant/branch-specific report templates.
- Patient and order identity checks before publication.
- Report number, issue date/time, author/reviewer/approver attribution.
- PDF generation in background worker.
- Private object storage; time-limited signed download URLs.
- Patient portal access only after authentication/verification.
- Report revocation/superseded status with reason and audit trail.
- Print-friendly A4 and configurable Bangla/English output.

## 5.10 Billing and payments
- Invoice, line items, taxes/fees if applicable, discount approval.
- Cash, bank, card, mobile financial service, gateway transaction reference.
- Partial payments, outstanding balances, receipts.
- Refund and cancellation with approval matrix.
- Daily cash closing and reconciliation.
- Immutable transaction ledger pattern; corrections through reversal/adjustment entries.
- Do not store card PAN/CVV; use a compliant payment provider.

## 5.11 Patient portal
- Secure account activation and identity verification.
- View own appointments, invoices, receipts, prescriptions and released reports.
- Download access logged and revocable.
- No patient search or access to another patient's record.
- Guardian/dependent access must be explicitly modeled and authorized.

## 5.12 Notifications
- Provider abstraction for SMS, email, and approved messaging channels.
- Templates in Bangla and English.
- Queue, retry, provider response, delivery status.
- Avoid including sensitive results in SMS; send secure portal link instead.
- Consent and opt-out handling.

## 5.13 Reports and analytics
- Daily patient count, appointment utilization, test volume, turnaround time.
- Pending samples, rejected samples, pending approvals.
- Revenue, discounts, dues, refunds, payment methods.
- Doctor/branch/service performance with appropriate access.
- Export with permission, watermark/metadata where appropriate, and audit log.
- Financial reports must reconcile with underlying transaction records.

---

# 6. Non-Functional Requirements

| Area | Target / requirement |
|---|---|
| Availability | Initial target 99.5% monthly, excluding announced maintenance |
| Performance | Common dashboard/API p95 under 500 ms under agreed load; reports async |
| Scale | Start with 1–50 tenants; design for horizontal growth |
| Security | OWASP ASVS-aligned controls; independent security review before production |
| Privacy | Data minimization, consent, access/correction/export processes |
| Reliability | Idempotent critical operations; durable queues |
| Recovery | Initial RPO 15 minutes and RTO 4 hours as proposed targets; test and cost-validate |
| Accessibility | WCAG 2.2 AA target for core workflows |
| Localization | Bangla and English; BDT; Asia/Dhaka timezone |
| Auditability | Actor, tenant, branch, action, resource, timestamp, reason, request ID |
| Maintainability | Typed contracts, modular code, migrations, automated tests |
| Portability | Tenant export in documented formats |
| Observability | Centralized logs, metrics, traces, alerting |

Targets are proposed engineering objectives and must be confirmed against budget, hosting, and customer contracts.

---

# 7. UX / UI Specification

## Design direction
- Premium, calm, clinical, high-contrast interface.
- Primary: deep teal / healthcare blue.
- Background: soft neutral grey; cards white.
- Typography: Inter for Latin and a tested Bangla font such as Noto Sans Bengali.
- Icons: Lucide.
- 8px spacing scale; 10–14px card radius.
- Responsive desktop/tablet/mobile.
- Dense data tables remain readable; avoid tiny typography.
- Keyboard navigation and visible focus states.
- Clear loading, empty, error, success, and permission-denied states.

## Main application shell
- Left collapsible sidebar.
- Top bar: branch switcher, global search, notifications, help, profile.
- Main content: page title, breadcrumbs, primary action, filters, content.
- Role-aware navigation; server authorization remains authoritative.

## Screen inventory
### Platform admin
1. Sign in / MFA
2. Platform overview
3. Tenant list and tenant details
4. Subscription and plans
5. Usage and billing
6. Platform users and support
7. System health
8. Security/audit events

### Organization admin
1. Overview dashboard
2. Branches and departments
3. Users, roles, permissions
4. Doctors and schedules
5. Patients
6. Appointments and queue
7. Test catalogue and packages
8. Lab worklist and sample tracking
9. Result entry and review
10. Report approvals and published reports
11. Billing, payments, refunds
12. Inventory (later)
13. Reports and settings

### Receptionist
- Quick patient search
- Register patient
- Book appointment / walk-in token
- Create diagnostic order
- Invoice and receive payment
- Print receipt / barcode labels

### Doctor
- Today's queue
- Patient summary and history
- Consultation/encounter
- Diagnosis and prescription
- Order tests
- Follow-up

### Lab
- Pending collection
- Barcode print
- Sample receipt/rejection
- Worklist
- Result entry
- Review / approval
- Report status

### Patient portal
- Dashboard
- Appointments
- Reports
- Prescriptions
- Invoices and receipts
- Profile, consent and access preferences

## UX rules
- One primary action per page.
- Search before creating a duplicate patient.
- Confirm irreversible or financially significant actions.
- Use status labels and timestamps, not color alone.
- Preserve form drafts safely where appropriate.
- Use server-side pagination, filtering, and sorting.
- Show branch and tenant context prominently.
- Do not expose patient details on public queue displays.

## UI references
- shadcn/ui: https://ui.shadcn.com/
- TailAdmin: https://tailadmin.com/
- Untitled UI: https://www.untitledui.com/
- Figma Community: https://www.figma.com/community
Build a MediCore design system rather than copying a template.

---

# 8. Recommended Technology Stack

## Frontend
- Next.js (App Router) + React + TypeScript
- Tailwind CSS
- shadcn/ui
- TanStack Query
- React Hook Form + Zod
- Recharts for analytics
- Playwright for end-to-end tests
- PWA capability as an optional later enhancement

## Backend
- NestJS + TypeScript
- REST API with OpenAPI/Swagger
- Prisma ORM (use SQL migrations and explicit database constraints)
- PostgreSQL
- Redis + BullMQ
- Worker application for PDF, notifications, exports, and scheduled tasks
- WebSocket/SSE only where live queue updates are required

## Infrastructure
- Docker and Docker Compose for local development
- Managed PostgreSQL with private networking
- Redis managed/private
- S3-compatible private object storage
- Cloudflare/WAF where appropriate
- Nginx or managed ingress
- GitHub Actions CI/CD
- Sentry and OpenTelemetry
- Infrastructure as code (Terraform when deployment complexity justifies it)

## Why modular monolith first
Start with one deployable API organized into strict business modules. Keep module boundaries, contracts, and event interfaces clear. Split services only when scale, team ownership, compliance, or independent deployment requires it. Premature microservices add operational complexity.

---

# 9. High-Level Architecture

```text
Web Browser / Tablet / Patient Portal
                 |
             Next.js
                 |
          HTTPS / API Client
                 |
        Reverse Proxy / WAF
                 |
      NestJS Modular Monolith API
                 |
   Auth + Tenant Context + RBAC + Validation
                 |
 ------------------------------------------------
 | Patients | Appointments | Doctors | Encounters |
 | LIS      | RIS          | Billing | Payments   |
 | Reports  | Inventory    | SaaS    | Audit      |
 ------------------------------------------------
       |              |              |
   PostgreSQL       Redis        Object Storage
       |              |
  Transaction DB   BullMQ
                      |
                 Worker Service
                /      |       \
             PDF     SMS/Email  Exports
                      |
              External Integrations
        FHIR / HL7 / ASTM / DICOM / Payment
```

## Request lifecycle
1. Authenticate user.
2. Resolve active organization and branch membership from server-side session/token.
3. Validate tenant and branch membership.
4. Apply permission guard and resource-level authorization.
5. Establish transaction-local PostgreSQL tenant context.
6. Execute tenant-scoped query with RLS as defense in depth.
7. Write audit event for sensitive actions.
8. Return minimal response; never expose internal secrets or unnecessary clinical data.

## Core architecture rules
- Tenant ID from client request is not proof of authorization.
- Every tenant-owned query is scoped.
- Cache keys include tenant and relevant branch/user scope.
- Queue jobs carry verified tenant context and re-authorize at worker execution.
- Object paths are tenant-scoped; bucket remains private.
- Platform-wide support access is a separate privileged workflow with reason and audit.
- Use idempotency keys for payment, order creation, and other retry-prone operations.

---

# 10. Database Architecture

## Tenancy model
Recommended MVP: shared PostgreSQL database, shared schema, `tenant_id` on all tenant-owned tables, and PostgreSQL Row Level Security (RLS) as defense in depth.

Use a server-established transaction-local tenant context, never a user-controlled tenant header alone. Test every tenant-owned table for cross-tenant denial.

For large enterprise customers, consider a dedicated database/schema deployment tier later.

## Core entity groups
### Platform
- organizations
- organization_settings
- branches
- departments
- subscriptions
- plans
- subscription_items / entitlements
- usage_records

### Identity
- users
- memberships
- roles
- permissions
- role_permissions
- membership_roles
- user_sessions
- mfa_methods
- api_keys (hashed/rotatable)

### Patient
- patients
- patient_identifiers
- patient_contacts
- patient_consents
- patient_relationships
- patient_documents

### Clinical
- doctors
- doctor_specialties
- doctor_schedules
- appointments
- queue_tickets
- encounters
- clinical_notes
- diagnoses
- prescriptions
- prescription_items

### Laboratory
- test_categories
- test_catalog
- test_parameters
- reference_ranges
- test_packages
- test_package_items
- lab_orders
- lab_order_items
- samples
- sample_events
- lab_worklists
- lab_results
- result_observations
- result_reviews
- report_versions
- critical_result_acknowledgements
- lab_quality_control (later)

### Radiology (later)
- imaging_modalities
- imaging_orders
- imaging_studies
- radiology_reports
- dicom_instances metadata (not necessarily binary data in PostgreSQL)

### Finance
- invoices
- invoice_items
- payments
- payment_allocations
- refunds
- cash_sessions
- ledger_entries
- discount_approvals

### Inventory / pharmacy (later)
- products / medicines
- suppliers
- stock_batches
- stock_movements
- purchase_orders
- goods_receipts
- dispensing_records

### Governance
- audit_events
- access_events
- notification_jobs
- data_export_jobs
- consent_events
- integration_connections
- webhook_events

## Required common columns
For tenant-owned tables, as appropriate:
- id (UUID)
- tenant_id (UUID, NOT NULL)
- branch_id (UUID, nullable only when organization-wide)
- created_at, updated_at (UTC)
- created_by, updated_by
- status / archived_at where appropriate
- version or row_version for concurrency-sensitive entities

## Constraints and indexing
- Composite uniqueness where tenant-scoped: `(tenant_id, patient_number)`.
- Foreign keys should include tenant consistency where practical, e.g. composite FK `(tenant_id, patient_id)`.
- Index `(tenant_id, branch_id, created_at)` for common lists.
- Index patient search keys using normalized phone/name/identifier strategy.
- Unique idempotency key scoped by tenant and operation.
- Use partial indexes for active records when justified.
- Avoid unbounded JSONB for core clinical facts; use typed columns/relations. JSONB is suitable for controlled extensible metadata and versioned form definitions.

## Data types and money
- UUID identifiers.
- `NUMERIC(14,2)` or suitable precision for money, not float.
- ISO currency code (BDT initially).
- Store timestamps in UTC; render in configured facility timezone.
- Store units explicitly with results; preserve original submitted value and normalized value if conversion is supported.
- Reference ranges are versioned and linked to the applicable test method/context.

## Important data integrity rules
- Published reports are immutable; corrections create a new version.
- Invoices and payments are not silently deleted; use reversal/adjustment entries.
- Patient merge is controlled, reversible where possible, and fully audited.
- Clinical records carry author, timestamp, status, and amendment reason.
- Test order items snapshot the catalogue metadata and price at order time.
- Sample chain-of-custody events are append-only.
- Critical result acknowledgement records who was notified, when, and outcome.

## Example relationship map
```text
Organization
 ├── Branch
 │    ├── Department
 │    ├── Appointment
 │    ├── LabOrder
 │    │    ├── LabOrderItem
 │    │    ├── Sample
 │    │    │    └── SampleEvent
 │    │    └── LabResult
 │    │         └── ReportVersion
 │    └── Invoice
 │         ├── InvoiceItem
 │         └── PaymentAllocation
 ├── User / Membership / Roles
 └── Patient
      ├── PatientIdentifier
      ├── Consent
      ├── Encounter
      ├── Appointment
      ├── Prescription
      ├── LabOrder
      └── Invoice
```

## Database migration discipline
- Every schema change via reviewed migration.
- No manual production edits.
- Backward-compatible expand/migrate/contract for risky changes.
- Seed demo data separately from production.
- Automated migration tests and rollback plan.
- Test tenant isolation and referential integrity on each release.

---

# 11. API Design

Base path: `/api/v1`

Use REST + OpenAPI. Use consistent response envelopes and error codes. Pagination should be cursor-based or bounded offset pagination.

Example endpoints:
```text
POST   /auth/login
POST   /auth/logout
POST   /auth/mfa/verify
GET    /me
GET    /organizations/current
GET    /branches
POST   /patients
GET    /patients?query=
GET    /patients/:id
POST   /appointments
PATCH  /appointments/:id/status
GET    /queue?branchId=&doctorId=
POST   /lab/orders
GET    /lab/orders/:id
POST   /lab/orders/:id/samples
PATCH  /lab/samples/:id/status
POST   /lab/results
POST   /lab/results/:id/submit-review
POST   /lab/results/:id/approve
POST   /lab/reports/:id/publish
GET    /patient-portal/reports
POST   /billing/invoices
POST   /billing/payments
POST   /billing/refunds
GET    /analytics/overview
GET    /audit-events
```

API rules:
- Validate all input at the boundary.
- DTOs must not expose database models directly.
- Use explicit permission decorators/guards.
- Use idempotency keys for payment and order operations.
- Use optimistic concurrency for editable records.
- Never trust client-supplied prices, role names, tenant IDs, or approval status.
- Rate-limit login, OTP, search, and public endpoints.
- Version API contracts and document breaking changes.

---

# 12. Security & Privacy Plan

## Identity
- Argon2id password hashing.
- MFA for privileged users; require MFA for platform administrators.
- Secure, HttpOnly, SameSite cookies for browser sessions.
- CSRF protection for cookie-authenticated mutations.
- Short-lived access tokens if token-based clients are required; rotate refresh tokens.
- Session/device list, revocation, login alerts.
- Password reset tokens are single-use, hashed at rest, and short-lived.

## Authorization
- RBAC plus resource-level rules and branch membership.
- Deny by default.
- Separate platform admin from tenant admin.
- No implicit support impersonation.
- Break-glass access, if offered, requires reason, time limit, alert, and audit.
- Re-check permission at worker and file-download boundaries.

## Data protection
- TLS in transit.
- Managed disk/database encryption at rest.
- Application-level field encryption for selected high-risk identifiers where justified.
- Key management via cloud KMS/secret manager; rotate keys.
- Private object storage and short-lived signed URLs.
- Do not log report contents, passwords, tokens, or unnecessary health data.
- Data retention and deletion policies must cover database, cache, files, exports, replicas, and backups.

## Audit
Capture:
- actor/user and membership
- tenant and branch
- action and resource type/ID
- timestamp, request/correlation ID
- reason for override/amendment/refund
- before/after diff for approved fields, with sensitive values redacted
- source IP/device metadata where lawful and proportionate

Audit records should be append-only from application perspective, with restricted DB privileges and tamper-evident storage/monitoring.

## Application security
- OWASP ASVS-based security checklist.
- Secure headers and CSP.
- Input validation and output encoding.
- Parameterized queries.
- Dependency and container scanning.
- SAST, DAST, secret scanning.
- Rate limiting and abuse monitoring.
- Upload MIME/type/size validation and malware scanning.
- Signed webhooks with replay protection.
- SSRF protection for URL-fetching integrations.
- Secure error handling; no stack traces in production.

## Backup and disaster recovery
Proposed initial targets (confirm with customer contracts):
- RPO: 15 minutes
- RTO: 4 hours
- Encrypted automated backups.
- Point-in-time recovery where supported.
- Separate backup credentials/account.
- Restore drills at least quarterly.
- Tenant-specific recovery tested without exposing other tenants.
- Document incident roles and customer communication.

## Incident response
1. Detect and triage.
2. Contain affected credentials/services.
3. Preserve logs and evidence.
4. Assess tenant and patient impact.
5. Notify facility/customer and authorities as required by applicable law.
6. Remediate and rotate credentials/keys.
7. Complete post-incident review and corrective actions.

---

# 13. Bangladesh Compliance & Operational Considerations

This product processes highly sensitive health data. Treat privacy, consent, security, and local health-facility requirements as launch blockers, not optional enhancements.

Research references to validate with local counsel:
- Bangladesh Personal Data Protection Act, 2026 (Act No. 63 of 2026): https://bdlaws.minlaw.gov.bd/act-1692.html
- DGHS private diagnostic centre licensing example / conditions: https://www.mygov.bd/
- DGHS Shared Health Record / OpenMRS+ overview: https://en.info.shr.dghs.gov.bd/hms/

Operational checklist:
- Confirm whether the facility is appropriately licensed for its services.
- Verify facility and clinician credentials through customer onboarding.
- Obtain documented controller/processor responsibilities in contracts.
- Publish privacy notice and data processing terms.
- Define lawful basis, consent, guardian handling, and withdrawal process.
- Determine hosting location and cross-border transfer restrictions.
- Define retention and deletion schedule by record type and legal requirement.
- Establish breach response and notification workflow.
- Review payment provider and messaging provider terms.
- Do not claim legal compliance until independently assessed.

**Important:** Health data includes information about physical/mental condition and healthcare service records. Obtain specialist legal advice on the Act, applicable rules, data classification, localization/transfer requirements, and commencement provisions.

---

# 14. Healthcare Interoperability

Design adapters, not hard-coded vendor dependencies.

| Standard | Purpose | Strategy |
|---|---|---|
| HL7 FHIR | Modern healthcare data exchange | Plan FHIR R4-compatible API profile first; assess R5 needs |
| HL7 v2 | Existing hospital interfaces | Adapter layer |
| ASTM | Lab analyzer connectivity | Vendor/device-specific validated adapters |
| DICOM | Medical imaging | Integrate with PACS / DICOM services |
| DICOMweb | Web imaging access | Use standards-compliant imaging service |
| ICD-10 | Diagnosis coding | Licensed/authorized terminology source |
| LOINC | Lab observation identifiers | Mapping layer |
| SNOMED CT | Clinical terminology | Check applicable licensing and local usage |

FHIR references:
- https://www.hl7.org/fhir/
- https://healthit.gov/interoperability/investments/fhir

Never claim a device integration is supported until tested with the exact analyzer model, protocol, firmware, and facility workflow.

---

# 15. Integrations

## MVP integrations
- SMS provider abstraction (choose local provider after delivery/price testing).
- Email provider.
- Payment gateway adapter (bKash/Nagad/cards only through authorized providers and contracts).
- PDF generation worker.
- Private object storage.

## Later integrations
- WhatsApp Business Platform, subject to policy and consent.
- FHIR endpoints.
- HL7 v2 interfaces.
- ASTM analyzer interfaces.
- PACS / DICOMweb.
- Accounting/export integrations.
- Biometric attendance devices, where lawful and justified.

All integrations require:
- Tenant-scoped credentials encrypted at rest.
- Secret rotation and revocation.
- Webhook signature verification.
- Replay protection.
- Retry/backoff and dead-letter queue.
- Integration health dashboard.
- Audit of configuration changes.

---

# 16. Deployment & Environments

## Environments
- Local development
- Shared development
- Staging / UAT
- Production

## Deployment topology
- Frontend deployment separately from API if useful.
- API and worker containers.
- Private PostgreSQL and Redis.
- Private object storage.
- Reverse proxy/WAF.
- Central monitoring and alerting.
- Secrets manager.

## CI/CD pipeline
1. Lint and format.
2. Type-check.
3. Unit tests.
4. Integration tests with PostgreSQL/Redis.
5. Migration validation.
6. Build containers.
7. SAST/dependency/secret scans.
8. Deploy to staging.
9. Playwright smoke tests.
10. Manual approval for production.
11. Deploy with health checks and rollback strategy.

## Operational dashboards
- API latency and error rates.
- DB connections, locks, slow queries.
- Queue depth and failed jobs.
- PDF generation failures.
- Notification delivery.
- Storage growth.
- Authentication anomalies.
- Cross-tenant access denials.
- Backup success and restore-test status.

---

# 17. Testing Strategy

## Unit tests
- Pricing and discounts.
- Appointment conflict checks.
- Sample status transitions.
- Result validation.
- Report versioning.
- Payment allocation and refund rules.
- Permission evaluation.

## Integration tests
- Tenant context and RLS.
- Branch-scoped access.
- Database constraints.
- Queue job authorization.
- Private file access.
- Payment idempotency.
- Notification retries.

## End-to-end tests
- Register patient → book appointment → create order → invoice → payment.
- Collect sample → enter result → verify → approve → publish report.
- Patient login → view own report.
- Refund with correct approval.
- User from Tenant A cannot access Tenant B patient/report/invoice.
- Receptionist cannot approve a lab report.
- Unauthorized user cannot download a private PDF.

## Clinical validation
- Test reference ranges approved by qualified laboratory professionals.
- Report templates approved by facility.
- Critical value workflows reviewed by clinicians/lab leads.
- Units and conversion logic validated.
- No unreviewed AI-generated clinical content in production.

## Performance tests
- Patient search under realistic dataset size.
- Concurrent reception users.
- Queue refresh load.
- Large PDF generation.
- Month-end reporting.
- Tenant noisy-neighbour tests.

---

# 18. Delivery Roadmap

Estimated planning ranges for a small capable team; not a guaranteed schedule.

| Stage | Deliverable | Estimate |
|---|---|---|
| 0 | Facility interviews, workflow validation | 1–2 weeks |
| 1 | Product requirements, UX flows, clickable prototype | 2–3 weeks |
| 2 | Tenant/auth/roles/branch foundation | 2–3 weeks |
| 3 | Patient, doctor, appointment, queue | 2–4 weeks |
| 4 | Test catalogue, orders, sample tracking | 3–4 weeks |
| 5 | Result entry, approval, PDF reports | 3–4 weeks |
| 6 | Billing, payments, patient portal | 2–4 weeks |
| 7 | Security hardening, QA, UAT, migration | 3–5 weeks |
| 8 | Pilot deployment and onboarding | 2–4 weeks |

A realistic MVP may take approximately 4–7 months depending on team size, scope, device integrations, and clinical validation. Do not compress security, data migration, and user acceptance testing to meet an arbitrary date.

## Pilot strategy
- Interview 5–8 facilities.
- Observe at least 2 complete patient-to-report workflows.
- Obtain anonymized sample forms, report layouts, and test catalogues.
- Secure 1–2 design partners.
- Run parallel operation before switching off the old process.
- Reconcile patient counts, invoices, payments, and reports.
- Train each role separately.
- Collect weekly feedback and measure workflow time.

---

# 19. Success Metrics

## Product metrics
- Weekly active staff by role.
- Patient registration completion time.
- Appointment no-show rate.
- Sample-to-report turnaround time.
- Report amendment rate.
- Invoice/payment reconciliation accuracy.
- Patient portal activation and report access.
- Support tickets per tenant.
- System uptime and API error rate.

## Business metrics
- Qualified demos per month.
- Demo-to-paid conversion.
- Customer acquisition cost.
- Monthly recurring revenue.
- Gross revenue retention and churn.
- Average revenue per facility.
- Onboarding time and support cost per tenant.

Do not use clinical outcome claims without a validated study.

---

# 20. Pricing Model — Hypothesis Only

Test willingness to pay with facilities before fixing public pricing.

Possible structure:
- Starter: single small clinic / limited users.
- Diagnostic: LIS workflow, report templates, sample tracking.
- Professional: multiple doctors, advanced billing, patient portal.
- Enterprise: multiple branches, integrations, custom SLA, dedicated infrastructure.

Potential commercial components:
- Monthly or annual subscription.
- One-time onboarding/data migration fee.
- Training fee for additional sessions.
- SMS/WhatsApp charges billed by usage.
- Analyzer/PACS integration setup and support.
- Dedicated hosting as an enterprise add-on.

Avoid pricing solely by number of patients if that discourages correct record keeping. Consider branch, active users, modules, storage, and integration complexity.

---

# 21. Key Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Incorrect clinical workflow | Validate with licensed professionals |
| Patient data leak | RLS, RBAC, resource checks, penetration test |
| Poor internet | Lightweight UI, retry-safe operations; offline mode later |
| Legacy data migration errors | Mapping, dry run, reconciliation, sign-off |
| Analyzer integration mismatch | Device-specific adapter and test bench |
| Report tampering | Immutable versions, signatures, audit |
| Payment duplication | Idempotency and reconciliation |
| Scope creep | Strict MVP and change control |
| High support burden | Training, onboarding checklist, role-based guides |
| Regulatory changes | Legal review and compliance register |

---

# 22. Definition of Done for MVP

MVP is not ready for production until:
- Tenant isolation tests pass for every tenant-owned table.
- Branch-level permissions pass.
- Critical actions are audited.
- Reports are private and versioned.
- Patient identity and duplicate workflows are tested.
- Payment idempotency and reconciliation pass.
- Backup restore is tested.
- Security review and vulnerability remediation are complete.
- Facility-specific report templates are signed off.
- Staff UAT passes for reception, doctor, lab, accounts, and admin.
- Data migration is reconciled and approved.
- Support and incident response process exists.
- Privacy notice, consent, contract, and retention processes are reviewed.

---

# 23. Claude Code / AI Development Instructions

Copy this into the root `CLAUDE.md` or provide it as the primary project instruction.

```text
You are the senior software architect and implementation engineer for MediCore,
a multi-tenant healthcare management SaaS for Bangladesh.

NON-NEGOTIABLE RULES
1. Read docs/PRD.md, docs/ARCHITECTURE.md, docs/DATABASE.md,
   docs/SECURITY.md, and docs/UI_UX.md before coding.
2. Do not generate the entire application in one pass.
3. Implement one vertical slice at a time with tests.
4. Use Next.js + TypeScript for frontend.
5. Use NestJS + TypeScript for backend.
6. Use PostgreSQL + Prisma, Redis + BullMQ.
7. Start with a modular monolith, not microservices.
8. Every tenant-owned record must be tenant-scoped.
9. Enforce tenant context server-side and PostgreSQL RLS as defense in depth.
10. Never trust tenant_id, role, price, approval state, or permissions from client input.
11. Use RBAC plus branch-level and resource-level authorization.
12. Use database transactions for financial and workflow-critical operations.
13. Use idempotency keys for payment and order creation.
14. Published clinical reports are immutable; corrections create a new version.
15. All sensitive operations must be audited.
16. Never let AI autonomously diagnose, prescribe, approve, or publish a clinical report.
17. Never store secrets in source code or commit .env files.
18. Add unit, integration, and E2E tests for every important workflow.
19. Use migrations for every database change.
20. Do not claim a feature is complete unless tests pass.

WORKFLOW
Phase A: Inspect repository and report current state.
Phase B: Create architecture decision records and project skeleton.
Phase C: Implement tenant/auth/roles/branch foundation.
Phase D: Implement patient registration and search.
Phase E: Implement appointments and queue.
Phase F: Implement diagnostic catalogue, orders, samples.
Phase G: Implement results, review, approval, report versioning.
Phase H: Implement invoices, payments, patient portal.
Phase I: Implement audit, monitoring, backups, security hardening.
Phase J: Pilot/UAT and deployment documentation.

For each phase:
- Explain the scope and files to be changed.
- Implement only that phase.
- Run formatting, lint, type-check, unit and relevant integration tests.
- Report files changed, migrations, tests, risks, and unfinished items.
- Stop and ask before expanding scope.

If a requirement is ambiguous or clinically significant, do not guess.
Create an open question and request confirmation from the product owner
or qualified healthcare professional.
```

## Recommended repository documentation
```text
CLAUDE.md
README.md
docs/
  PRD.md
  PRODUCT_ANALYSIS.md
  ARCHITECTURE.md
  DATABASE.md
  DATA_DICTIONARY.md
  API_SPECIFICATION.md
  SECURITY.md
  PRIVACY_AND_COMPLIANCE.md
  UI_UX.md
  DESIGN_SYSTEM.md
  WORKFLOWS.md
  INTEGRATIONS.md
  TEST_PLAN.md
  DEPLOYMENT.md
  DISASTER_RECOVERY.md
  DEVELOPMENT_ROADMAP.md
  OPEN_QUESTIONS.md
  adr/
```

---

# 24. Open Questions Before Implementation

These are product decisions to validate, not reasons to block initial planning:
1. Should first pilot be a diagnostic centre, a clinic, or a combined facility?
2. Will the first deployment be cloud-only, or must a facility continue operating during internet outages?
3. Which local SMS and payment providers will be used?
4. Which exact report formats and test catalogues are required by the first pilot?
5. Which analyzer models (if any) must be integrated in the first release?
6. Is a patient mobile app required, or is a responsive web portal sufficient?
7. Which data hosting location and retention policy are acceptable to the first customers?
8. What is the initial implementation budget and available development team?

## Final recommendation
Build the MVP around a real diagnostic centre's complete workflow, from patient registration to report delivery and payment reconciliation. Validate with a design partner before expanding into a full hospital ERP. Keep the database, permissions, audit, and integration boundaries enterprise-ready from the beginning.
