import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Session, TenantContext } from '../access/context.js';
import { AuthService } from '../auth/auth.service.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { Files } from '../reports/files.js';
import { holdState } from '../reports/reports.service.js';

const missing = () => new AppError(404, 'NOT_FOUND', 'Not found');

@Injectable()
export class PortalService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(Files) private readonly files: Files,
  ) {}

  async invite(ctx: TenantContext, patientId: string, relationship: string) {
    const result = await this.db.run(ctx, async (tx) => {
      const patient = await tx.patients.findFirst({ where: { id: patientId, merged_into_id: null } });
      if (!patient) throw missing();
      const phone = patient.phone;
      if (!phone) throw new AppError(400, 'PHONE_REQUIRED', 'Record the patient’s phone number first');

      const [existing] = await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id, status FROM auth_find_user(${phone})`;
      const userId = existing?.id ?? randomUUID();
      // createMany: the new user is not readable until the link below exists.
      if (!existing) await tx.users.createMany({ data: [{ id: userId, phone, full_name: (patient.name_bn ?? patient.name_en)! }] });
      await tx.patient_user_links.upsert({
        where: { patient_id_user_id: { patient_id: patientId, user_id: userId } },
        create: { tenant_id: ctx.tenantId, patient_id: patientId, user_id: userId, relationship, verified_at: new Date() },
        update: { relationship, verified_at: new Date(), revoked_at: null },
      });
      await audit(tx, ctx, 'portal.invite', 'patient', patientId, { relationship });
      return { userId, phone, needsPassword: !existing || existing.status === 'invited' };
    });
    // The link goes to the patient's phone, never back to the staff member.
    if (result.needsPassword) await this.auth.issuePasswordLink(result.userId, result.phone, 'portal_claim');
    return { sent: result.needsPassword };
  }

  private links(session: Session) {
    return this.db.run({ userId: session.userId }, (tx) =>
      tx.patient_user_links.findMany({ where: { user_id: session.userId, revoked_at: null, verified_at: { not: null } } }),
    );
  }

  /** One organization at a time, and inside it only the linked patients. */
  private within<T>(session: Session, tenantId: string, work: (tx: Tx) => Promise<T>) {
    return this.db.run({ tenantId, userId: session.userId, branchIds: '*' }, work);
  }

  async overview(session: Session) {
    const links = await this.links(session);
    const out = [];
    for (const tenantId of new Set(links.map((l) => l.tenant_id))) {
      const patientIds = links.filter((l) => l.tenant_id === tenantId).map((l) => l.patient_id);
      out.push(
        await this.within(session, tenantId, async (tx) => {
          const tenant = await tx.tenants.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, status: true } });
          if (tenant.status !== 'active' && tenant.status !== 'trial') return null;
          const patients = await tx.patients.findMany({ where: { id: { in: patientIds } } });
          const reports = await tx.report_versions.findMany({
            where: { status: 'published', lab_orders: { patient_id: { in: patientIds } } },
            include: { lab_orders: { include: { lab_order_items: { where: { status: { not: 'cancelled' } } } } } },
            orderBy: { published_at: 'desc' },
            take: 100,
          });
          const bills = await tx.$queryRaw<{ invoice_number: string; created_at: Date; total: string; due: string; patient_id: string }[]>`
            SELECT i.invoice_number, i.created_at, i.total::text, b.due::text, i.patient_id
            FROM invoices i JOIN invoice_balances b ON b.invoice_id = i.id
            WHERE i.status = 'issued' AND i.patient_id = ANY(${patientIds}::uuid[]) ORDER BY i.created_at DESC LIMIT 100`;
          const appointments = await tx.appointments.findMany({
            where: { patient_id: { in: patientIds } },
            include: { doctor_sessions: { include: { doctors: true } } },
            orderBy: { created_at: 'desc' },
            take: 50,
          });
          // Prescriptions carry no branch of their own; the signed header already holds what was printed.
          const prescriptions = await tx.prescriptions.findMany({
            where: { status: 'signed', encounters: { patient_id: { in: patientIds } } },
            include: { encounters: { select: { patient_id: true, follow_up_date: true } }, prescription_items: { orderBy: { sort_order: 'asc' } } },
            orderBy: { signed_at: 'desc' },
            take: 50,
          });
          const name = new Map(patients.map((p) => [p.id, (p.name_bn ?? p.name_en)!]));
          const listed = [];
          for (const r of reports) {
            const { held } = await holdState(tx, tenantId, r.order_id, r.id);
            listed.push({
              id: r.id, number: r.report_number, version: r.version, publishedAt: r.published_at, held,
              patient: name.get(r.lab_orders.patient_id), tests: r.lab_orders.lab_order_items.map((i) => i.test_name),
            });
          }
          return {
            tenantId,
            name: tenant.name,
            reports: listed,
            bills: bills.map((b) => ({ number: b.invoice_number, createdAt: b.created_at, total: b.total, due: b.due, patient: name.get(b.patient_id) })),
            prescriptions: prescriptions.map((p) => ({
              id: p.id, signedAt: p.signed_at, patient: name.get(p.encounters.patient_id),
              doctor: (p.signed_header as { doctor?: string } | null)?.doctor,
              followUpDate: p.encounters.follow_up_date?.toISOString().slice(0, 10) ?? null,
              advice: p.advice,
              items: p.prescription_items.map((i) => ({
                medicine: i.medicine, strength: i.strength, dose: i.dose, route: i.route, frequency: i.frequency, duration: i.duration, instructions: i.instructions,
              })),
            })),
            appointments: appointments.map((a) => ({
              date: a.doctor_sessions.session_date.toISOString().slice(0, 10), serial: a.serial_no, status: a.status,
              doctor: a.doctor_sessions.doctors.name, patient: name.get(a.patient_id),
            })),
          };
        }),
      );
    }
    return out.filter(Boolean);
  }

  /** Anything not published, not theirs or still held answers the same way a missing report would, except the hold. */
  async download(session: Session, tenantId: string, id: string) {
    const patientIds = (await this.links(session)).filter((l) => l.tenant_id === tenantId).map((l) => l.patient_id);
    if (patientIds.length === 0) throw missing();
    const report = await this.within(session, tenantId, async (tx) => {
      const found = await tx.report_versions.findFirst({
        where: { id, status: 'published', lab_orders: { patient_id: { in: patientIds } }, branches: { tenants: { status: { in: ['active', 'trial'] } } } },
        include: { files: true },
      });
      if (!found) throw missing();
      if ((await holdState(tx, tenantId, found.order_id, id)).held) throw new AppError(403, 'REPORT_HELD', 'Clear the due to download this report');
      await audit(tx, { tenantId, userId: session.userId }, 'portal.report_download', 'report', id);
      return found;
    });
    return { name: `${report.report_number}-v${report.version}`, body: await this.files.get(report.files) };
  }
}
