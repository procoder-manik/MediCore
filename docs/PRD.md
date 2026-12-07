# Product requirements (v1)

MediCore is a working name; trademark and domain are not checked.

## Idea
One system that follows a patient from the front desk to the delivered report and the reconciled payment.

**Customer:** independent diagnostic centre or clinic, 1–5 branches, 5–100 staff.
**Buyer:** owner or director. **Users:** receptionist, doctor, lab technician, lab approver/pathologist, cashier/accountant, admin, patient, SaaS platform admin.

## Problems to validate with real facilities (hypotheses)
Paper/spreadsheet records; hard-to-manage doctor serials; samples that cannot be traced; slow report correction and delivery; owners without a view of collections, dues, discounts and referral payouts; patients revisiting only to collect reports.

## Reference products (names from the earlier draft; their features are not verified)
MedAssist, DT Medix, ChamberBD, EMSL, Medico, MediSpa (Bangladesh). Open source to study: OpenMRS, Bahmni, OpenELIS Global. Check each licence before reusing any code.

Differentiate on: fast Bangla-first front desk, sample-to-report traceability, safe report versioning, easy onboarding.

## In scope
| ID | Requirement |
|---|---|
| TEN | Tenant onboarding, status, plan limits; branches, departments, settings |
| IAM | Sign-in, invitation, password reset, session revocation, MFA for admins, roles per branch |
| PAT | Register, search, patient number, duplicate warning, reviewed merge, consent |
| APT | Doctor profile and schedule, dated chamber session, serial number, queue |
| CLN | Consultation, vitals, diagnosis text, prescription, addendum |
| CAT | Tests, parameters, reference ranges, packages, branch prices |
| REF | Referrers, commission rules, commission ledger with reversals, payout report |
| LAB | Order, barcode, collection, rejection/recollection, result entry, verify, approve, critical-value acknowledgement |
| REP | PDF report (bn/en), publish, amend, revoke, secure download |
| FIN | Invoice, approved discount, partial payment, due, receipt, refund, cash session/day close |
| POR | Patient portal: appointments, published reports, prescriptions, bills |
| NOT | SMS/email behind a provider interface; ships with a log-only provider until one is chosen |
| RPT | Dashboard, collections, dues, test volume, turnaround time, audit viewer, CSV export |

## Out of scope
IPD, beds, OT, emergency, pharmacy stock, insurance, full accounting, payroll/HR, PACS/DICOM, analyzer integration, native apps, offline mode, telemedicine, national health-record integration, any AI clinical decision.

Later: pharmacy and IPD (release 2); RIS/PACS, analyzers, FHIR/HL7, enterprise analytics (release 3).

## Core workflows and acceptance
1. **Registration** — search first; duplicates are suggested, never auto-merged.
2. **Serial** — book into a doctor session; concurrent booking never exceeds capacity; public queue screens show serial numbers, not names.
3. **Order → bill → sample → result → report** — price and test name are snapshotted; one tube may serve several tests; a rejected sample needs a reason and a replacement sample; only approved results can be published.
4. **Release with dues** — tenant setting `report_release_policy`: `hold_until_paid` (default) withholds patient download while a balance is due; `allow_with_due` releases. Staff with `report.release_override` may release one report with a reason (audited). Critical-value notification to the clinician is never held for payment.
5. **Amendment** — new result version and new report version with a reason; the old one becomes `superseded`.
6. **Billing** — server computes totals; retries never double-charge; corrections are void or refund.
7. **Commission** — earned per order item on the price actually billed (after discount, pro rata), reversed on cancel/refund; visible only to owner and permitted accounts staff.
8. **Portal** — a patient sees only linked patients' published reports; download is logged.

## Quality targets (proposed, confirm against budget and contracts)
99.5% monthly availability; common API p95 under 500 ms; RPO 15 min; RTO 4 h; WCAG 2.2 AA for main workflows; portal usable at 360 px.

## Success measures
Registration time, sample-to-report turnaround, rejected-sample rate, amendment rate, daily collection mismatch, portal activation, support tickets per tenant.

## Pricing (hypothesis to test)
Per branch monthly/annual subscription with module tiers, one-time onboarding/migration fee, SMS billed by usage.

## Launch gate
Clinical sign-off of catalogue, ranges and report templates; isolation tests; independent security review; restore drill; legal review; staff UAT; reconciled data migration.
