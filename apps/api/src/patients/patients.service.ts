import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { RateLimit } from '../common/rate-limit.js';
import type { Prisma } from '../generated/client.js';
import { visiblePatients } from './visibility.js';
import { latinDigits, normalizePhone, type PatientFields, type Registration, todayInDhaka } from './patients.input.js';

const PAGE = 20;
const SEARCHES_PER_WINDOW = 600;

type Row = Prisma.patientsGetPayload<object>;

const summary = (p: Row) => ({
  id: p.id,
  patientNumber: p.patient_number,
  nameEn: p.name_en,
  nameBn: p.name_bn,
  phone: p.phone,
  sex: p.sex,
  dateOfBirth: p.date_of_birth?.toISOString().slice(0, 10) ?? null,
  dobIsEstimated: p.dob_is_estimated,
});

/** An age given at the desk becomes an estimated date of birth. */
function birth(input: PatientFields) {
  if (input.dateOfBirth) return { date_of_birth: new Date(input.dateOfBirth), dob_is_estimated: false };
  if (input.ageYears === undefined) return { date_of_birth: null, dob_is_estimated: false };
  const date = new Date(todayInDhaka());
  date.setUTCFullYear(date.getUTCFullYear() - input.ageYears);
  return { date_of_birth: date, dob_is_estimated: true };
}

const columns = (input: PatientFields) => ({
  name_en: input.nameEn ?? null,
  name_bn: input.nameBn ?? null,
  phone: input.phone ?? null,
  email: input.email ?? null,
  sex: input.sex,
  address: input.address ?? null,
  emergency_contact_name: input.emergencyContactName ?? null,
  emergency_contact_phone: input.emergencyContactPhone ?? null,
});

/** Patients belong to the organization, so every branch finds the same record. */
@Injectable()
export class PatientsService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(RateLimit) private readonly rateLimit: RateLimit,
  ) {}

  /** The term comes in a request body so names and phone numbers stay out of URL logs. */
  async search(ctx: TenantContext, q: string, page: number) {
    await this.rateLimit.hit(`patient-search:${ctx.userId}`, SEARCHES_PER_WINDOW);
    const where: Prisma.patientsWhereInput = { merged_into_id: null };
    if (q) {
      const plain = latinDigits(q);
      if (/^[+\d][\d\s()-]*$/.test(plain)) {
        const digits = normalizePhone(plain);
        where.OR = [{ phone: { contains: digits } }, { patient_number: { endsWith: digits } }];
      } else {
        where.OR = [
          { name_en: { contains: q, mode: 'insensitive' } },
          { name_bn: { contains: q } },
          { patient_number: { equals: q, mode: 'insensitive' } },
        ];
      }
    }
    return this.db.run(ctx, async (tx) => {
      // One extra row tells whether there is a next page.
      const rows = await tx.patients.findMany({ where: { AND: [where, visiblePatients(ctx)] }, orderBy: [{ created_at: 'desc' }, { id: 'asc' }], skip: (page - 1) * PAGE, take: PAGE + 1 });
      return { items: rows.slice(0, PAGE).map(summary), page, hasMore: rows.length > PAGE };
    });
  }

  /** Same phone, or same name with the same date of birth. Suggested to a person, never merged. */
  private duplicates(tx: Tx, input: Registration) {
    const names: Prisma.patientsWhereInput[] = [];
    if (input.nameEn) names.push({ name_en: { equals: input.nameEn, mode: 'insensitive' } });
    if (input.nameBn) names.push({ name_bn: input.nameBn });
    const dob = birth(input).date_of_birth;
    const or: Prisma.patientsWhereInput[] = [];
    if (input.phone) or.push({ phone: input.phone });
    if (dob) or.push({ date_of_birth: dob, OR: names });
    return or.length ? tx.patients.findMany({ where: { merged_into_id: null, OR: or }, take: 5 }) : Promise.resolve([]);
  }

  register(ctx: TenantContext, input: Registration) {
    return this.db.run(ctx, async (tx) => {
      if (!input.confirmNew) {
        const found = await this.duplicates(tx, input);
        if (found.length) return { created: null, duplicates: found.map(summary) };
      }
      const [counter] = await tx.$queryRaw<{ value: bigint }[]>`SELECT next_number('patient') AS value`;
      const patient = await tx.patients.create({
        data: {
          tenant_id: ctx.tenantId,
          patient_number: `P-${String(counter!.value).padStart(6, '0')}`,
          created_by: ctx.userId,
          ...columns(input),
          ...birth(input),
        },
      });
      await tx.patient_consents.createMany({
        data: ([['records', input.consentRecords], ['sms', input.consentSms]] as const).map(([purpose, granted]) => ({
          tenant_id: ctx.tenantId, patient_id: patient.id, purpose, granted, recorded_by: ctx.userId,
        })),
      });
      await audit(tx, ctx, 'patient.create', 'patient', patient.id, input.confirmNew ? { duplicateWarning: 'overridden' } : {});
      return { created: summary(patient), duplicates: [] };
    });
  }

  /** A patient outside the person's work answers like one that does not exist. */
  private async find(ctx: TenantContext, tx: Tx, id: string) {
    const patient = await tx.patients.findFirst({ where: { AND: [{ id }, visiblePatients(ctx)] } });
    if (!patient) throw new AppError(404, 'NOT_FOUND', 'Patient not found');
    return patient;
  }

  get(ctx: TenantContext, id: string) {
    return this.db.run(ctx, async (tx) => {
      const p = await this.find(ctx, tx, id);
      const consents = await tx.patient_consents.findMany({ where: { patient_id: id }, orderBy: { recorded_at: 'desc' } });
      await audit(tx, ctx, 'patient.view', 'patient', id);
      return {
        ...summary(p),
        email: p.email,
        address: p.address,
        emergencyContactName: p.emergency_contact_name,
        emergencyContactPhone: p.emergency_contact_phone,
        // Newest first; the first entry per purpose is the current choice.
        consents: consents.map((c) => ({ purpose: c.purpose, granted: c.granted, recordedAt: c.recorded_at })),
      };
    });
  }

  update(ctx: TenantContext, id: string, input: PatientFields) {
    return this.db.run(ctx, async (tx) => {
      const before = await this.find(ctx, tx, id);
      // An untouched estimated date stays estimated.
      const unchanged = input.dateOfBirth && input.dateOfBirth === before.date_of_birth?.toISOString().slice(0, 10);
      const next = { ...columns(input), ...(unchanged ? {} : birth(input)) };
      const changed = Object.entries(next)
        .filter(([key, value]) => String(value ?? '') !== String(before[key as keyof Row] ?? ''))
        .map(([key]) => key);
      const patient = await tx.patients.update({ where: { id }, data: { ...next, updated_at: new Date() } });
      // Field names only: the values are patient data.
      await audit(tx, ctx, 'patient.update', 'patient', id, { fields: changed.join(',') });
      return summary(patient);
    });
  }
}
