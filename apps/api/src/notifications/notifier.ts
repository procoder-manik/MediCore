import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { Db, type Tx } from '../common/db.js';
import { Mailer } from '../common/mailer.js';

const ATTEMPTS = 5;

/** The job is stored with the action that caused it, so a message that failed to leave can be sent again. */
@Injectable()
export class Notifier {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Mailer) private readonly mailer: Mailer,
  ) {}

  /** Returns nothing when there is no phone to send to. */
  async queue(tx: Tx, tenantId: string, patientId: string, template: string) {
    const patient = await tx.patients.findFirst({ where: { id: patientId }, select: { phone: true } });
    if (!patient?.phone) return null;
    const job = await tx.notification_jobs.create({
      data: { tenant_id: tenantId, patient_id: patientId, channel: 'sms', template_key: template },
    });
    return job.id;
  }

  /** Never throws: the action that queued the message has already happened. */
  async send(ctx: TenantContext, id: string) {
    try {
      const job = await this.db.run(ctx, (tx) => tx.notification_jobs.findFirst({ where: { id }, include: { patients: true } }));
      if (!job || job.status === 'sent' || job.status === 'dead') return;
      let status = 'sent';
      try {
        await this.mailer.sendNotice(job.patients!.phone!, job.template_key);
      } catch {
        status = job.attempts + 1 >= ATTEMPTS ? 'dead' : 'failed';
      }
      await this.db.run(ctx, (tx) => tx.notification_jobs.update({ where: { id }, data: { status, attempts: { increment: 1 } } }));
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', message: 'notification not sent', job: id, error: (error as Error).name }));
    }
  }
}
