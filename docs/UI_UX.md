# UI / UX

`ui/mockup.html` shows the intended look of the main screens. It is a visual reference, not production code.

## Design tokens
Primary `#176B87`, accent `#218C9A`, background `#F5F7FA`, surface `#FFFFFF`, text `#172B3A`, muted `#617482`, success `#16845B`, warning `#9A6414`, danger `#B83232`.
Plus Jakarta Sans + Hind Siliguri (fetched at build, served by the app); Lucide icons; each work area is marked by a blood-tube cap colour (`globals.css`); 8 px spacing; radius 8 (inputs) / 12 (cards); borders before shadows.

## Shell
Staff: sidebar (drawer on small screens), top bar with branch switcher, global search, language switch, user menu. Portal: Home, Appointments, Reports, Bills, Profile.

## Screens
| Area | Screens |
|---|---|
| Auth | sign in, MFA, reset |
| Platform | tenants, tenant detail, plans |
| Admin | dashboard, branches, staff and roles, doctors and sessions, catalog, packages, referrers, settings, audit |
| Reception | patient search/register, patient profile, serial queue, new order + bill, payment, receipt/barcode print |
| Doctor | my queue, consultation, prescription, test order |
| Lab | collection, receiving, worklist, result entry, verification/approval, report preview |
| Cashier | invoices, dues, refunds, cash session, commission payout |
| Portal | home, appointments, reports, prescriptions, bills, profile |

## Rules
- Search before create. Keyboard-first front desk (Enter moves on; no mouse needed to add a test).
- Status shows text, not only colour.
- Patient name, ID, age and sex stay visible on result entry and approval.
- Confirm refund, void, publish, amend, merge and suspension; ask for a reason where required.
- Every list: server pagination plus loading, empty, error and permission-denied states.
- All text in `bn`/`en` files; BDT formatting; show times in tenant timezone.

## Inspiration
[shadcn/ui](https://ui.shadcn.com/) (build with this), [TailAdmin](https://tailadmin.com/), [Untitled UI](https://www.untitledui.com/), [Figma Community](https://www.figma.com/community). Check template licences before copying.
