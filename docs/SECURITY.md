# Security and privacy

## Main threats
Cross-tenant or cross-patient ID guessing, branch privilege escalation, stolen staff account, insider misuse, leaked report links, duplicate payment callbacks, patient data in logs or SMS, exposed backups.

## Controls
- Argon2id; HttpOnly, Secure, SameSite cookies; CSRF protection; session revocation; MFA required for platform and tenant admins.
- Deny by default; permission check on every route; RLS as the second wall (see DATABASE.md for what it does not cover).
- Rate limits on login, OTP, search and public endpoints; no account enumeration.
- TLS; encryption at rest; secrets in a secret manager.
- Private bucket, random object keys, upload type/size checks and malware scan; signed URL (short expiry) only after authorization, and each download audited.
- SMS/email never contain results, only a portal link.
- Redact patient data from logs and error tracking.
- CI: dependency, secret and static scanning. Independent penetration test before launch.
- Platform support access is time-limited, reason-coded and audited.

## Role presets (facility confirms)
| Action | Reception | Doctor | Lab tech | Lab approver | Cashier | Admin |
|---|---|---|---|---|---|---|
| Register/search patient | ✓ | assigned | limited | limited | billing | ✓ |
| Book serial | ✓ | view own | | | | ✓ |
| Sign consultation/prescription | | ✓ | | | | |
| Create order | ✓ | ✓ | | | | ✓ |
| Sample collect/receive | | | ✓ | ✓ | | |
| Enter result | | | ✓ | ✓ | | |
| Approve and publish | | | | ✓ | | |
| Take payment | if granted | | | | ✓ | ✓ |
| Discount/refund approval | | | | | by limit | ✓ |
| Commission view | | | | | if granted | owner |
| Manage roles | | | | | | ✓ |

## Privacy and Bangladesh law
- Collect the minimum; record consent; support access and correction requests; define retention per record type.
- Personal Data Protection Act, 2026 (Act 63 of 2026) applies to this kind of system and treats health data as sensitive. Secondary sources also mention in-country storage duties for some data classes. **The primary text has not been reviewed.** A Bangladeshi lawyer must confirm hosting location, cross-border transfer, consent and breach duties before choosing a cloud region.
- No compliance claim without independent assessment.

## Incidents
Detect → contain → preserve evidence → assess tenant/patient impact → notify as law and contract require → rotate → review.
