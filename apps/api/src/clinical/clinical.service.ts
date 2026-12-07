import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { sha256 } from '../common/crypto.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import type { Prisma } from '../generated/client.js';
import { todayInDhaka } from '../patients/patients.input.js';
import type { Addendum, Note, Prescription } from './clinical.controller.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Not found');
const badState = (message: string) => new AppError(409, 'BAD_STATE', message);
const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

const noteOf = (e: Prisma.encountersGetPayload<object>) => ({
  chiefComplaint: e.chief_complaint, history: e.history, examination: e.examination, assessment: e.assessment, plan: e.plan,
  followUpDate: day(e.follow_up_date), vitals: e.vitals as Record<string, string | null>,
});
const withItems = { prescription_items: { orderBy: { sort_order: 'asc' } } } as const;
const contentOf = (p: Prisma.prescriptionsGetPayload<{ include: typeof withItems }>) => ({
  advice: p.advice,
  items: p.prescription_items.map((i) => ({
    medicine: i.medicine, strength: i.strength, dose: i.dose, route: i.route, frequency: i.frequency, duration: i.duration, instructions: i.instructions,
  })),
});
/** What the doctor had on screen. Signing something else is refused. */
const digest = (content: object) => sha256(JSON.stringify(content));
const changed = () => new AppError(409, 'RECORD_CHANGED', 'The record changed; check it again before signing');

type Doctor = Prisma.doctorsGetPayload<object>;

/** Consultations and prescriptions. Everything here is written and read by doctors only. */
@Injectable()
export class ClinicalService {
  constructor(@Inject(Db) private readonly db: Db) {}

  private run<T>(ctx: TenantContext, work: (tx: Tx, doctor: Doctor, branchId: string) => Promise<T>) {
    const branchId = ctx.branchId;
    if (!branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
    // The permission itself: owning the organization does not make someone a doctor.
    if (!ctx.permissions.has('clinical.sign')) throw new AppError(403, 'FORBIDDEN', 'Only a doctor may do this');
    return this.db.run({ ...ctx, branchIds: branchId }, async (tx) => {
      const doctor = await tx.doctors.findFirst({ where: { user_id: ctx.userId, is_active: true } });
      if (!doctor) throw new AppError(403, 'DOCTOR_NOT_LINKED', 'Your account is not linked to a doctor profile');
      return work(tx, doctor, branchId);
    });
  }

  /** The doctor's own consultation, locked, so edits and signing happen one after another. */
  private async own(tx: Tx, doctor: Doctor, id: string) {
    await tx.$queryRaw`SELECT 1 FROM encounters WHERE id = ${id}::uuid FOR UPDATE`;
    const encounter = await tx.encounters.findFirst({ where: { id, doctor_id: doctor.id } });
    if (!encounter) throw notFound();
    return encounter;
  }

  queue(ctx: TenantContext, date: string) {
    return this.run(ctx, async (tx, doctor) => {
      const rows = await tx.appointments.findMany({
        where: { doctor_sessions: { doctor_id: doctor.id, session_date: new Date(date) }, status: { notIn: ['cancelled', 'no_show'] } },
        include: { patients: true, encounters: { select: { id: true, status: true } } },
        orderBy: [{ doctor_sessions: { starts_at: 'asc' } }, { serial_no: 'asc' }],
      });
      return rows.map((a) => ({
        appointmentId: a.id, serial: a.serial_no, status: a.status, reason: a.reason,
        patient: a.patients.name_bn ?? a.patients.name_en, patientNumber: a.patients.patient_number,
        encounterId: a.encounters[0]?.id ?? null, encounterStatus: a.encounters[0]?.status ?? null,
      }));
    });
  }

  start(ctx: TenantContext, appointmentId: string) {
    return this.run(ctx, async (tx, doctor, branchId) => {
      await tx.$queryRaw`SELECT 1 FROM appointments WHERE id = ${appointmentId}::uuid FOR UPDATE`;
      const appointment = await tx.appointments.findFirst({ where: { id: appointmentId, doctor_sessions: { doctor_id: doctor.id } } });
      if (!appointment) throw notFound();
      const existing = await tx.encounters.findFirst({ where: { appointment_id: appointmentId } });
      if (existing) return { id: existing.id };
      if (appointment.status !== 'in_consultation' && appointment.status !== 'completed') throw badState('Call the patient in first');
      const row = await tx.encounters.create({
        data: { tenant_id: ctx.tenantId, branch_id: branchId, patient_id: appointment.patient_id, doctor_id: doctor.id, appointment_id: appointmentId },
      });
      await audit(tx, ctx, 'encounter.start', 'encounter', row.id);
      return { id: row.id };
    });
  }

  get(ctx: TenantContext, id: string) {
    return this.run(ctx, async (tx, doctor) => {
      const found = await tx.encounters.findFirst({
        where: { id },
        include: {
          patients: true, doctors: true, appointments: { include: { doctor_sessions: true } },
          encounter_addenda: { orderBy: { created_at: 'asc' } },
          prescriptions: { include: withItems },
        },
      });
      if (!found) throw notFound();
      const mine = found.doctor_id === doctor.id;
      // A colleague's note is readable once signed, and only for a patient this doctor also consults.
      if (!mine && (found.status !== 'signed' || !(await tx.encounters.count({ where: { patient_id: found.patient_id, doctor_id: doctor.id } })))) {
        throw notFound();
      }
      const history = await tx.encounters.findMany({
        where: { patient_id: found.patient_id, status: 'signed', id: { not: id } },
        include: { doctors: { select: { name: true } } },
        orderBy: { signed_at: 'desc' },
        take: 20,
      });
      await audit(tx, ctx, 'encounter.view', 'encounter', id);
      const patient = found.patients;
      const content = noteOf(found);
      return {
        id, status: found.status, mine, signedAt: found.signed_at, doctor: found.doctors.name,
        date: day(found.appointments?.doctor_sessions.session_date ?? null),
        patient: {
          number: patient.patient_number, name: patient.name_bn ?? patient.name_en, sex: patient.sex,
          dateOfBirth: day(patient.date_of_birth), dobIsEstimated: patient.dob_is_estimated,
        },
        ...content,
        seen: digest(content),
        addenda: found.encounter_addenda.map((a) => ({ id: a.id, note: a.note, reason: a.reason, createdAt: a.created_at })),
        prescriptions: found.prescriptions
          .filter((p) => mine || p.status === 'signed')
          .sort((x, y) => (y.signed_at?.getTime() ?? Infinity) - (x.signed_at?.getTime() ?? Infinity))
          .map((p) => ({ id: p.id, status: p.status, signedAt: p.signed_at, header: p.signed_header, ...contentOf(p), seen: digest(contentOf(p)) })),
        pastVisits: history.map((h) => ({ id: h.id, signedAt: h.signed_at, doctor: h.doctors.name, chiefComplaint: h.chief_complaint, assessment: h.assessment })),
      };
    });
  }

  save(ctx: TenantContext, id: string, input: Note) {
    return this.run(ctx, async (tx, doctor) => {
      const encounter = await this.own(tx, doctor, id);
      if (encounter.status !== 'draft') throw badState('A signed consultation cannot change; add an addendum');
      if (input.followUpDate && input.followUpDate < todayInDhaka()) throw new AppError(400, 'VALIDATION', 'The date has passed', ['followUpDate']);
      await tx.encounters.update({
        where: { id },
        data: {
          chief_complaint: input.chiefComplaint, history: input.history, examination: input.examination,
          assessment: input.assessment, plan: input.plan, vitals: input.vitals,
          follow_up_date: input.followUpDate ? new Date(input.followUpDate) : null,
        },
      });
      await audit(tx, ctx, 'encounter.save', 'encounter', id);
      return { id };
    });
  }

  sign(ctx: TenantContext, id: string, seen: string) {
    return this.run(ctx, async (tx, doctor) => {
      const encounter = await this.own(tx, doctor, id);
      if (encounter.status !== 'draft') throw badState('Already signed');
      if (digest(noteOf(encounter)) !== seen) throw changed();
      if (!encounter.chief_complaint && !encounter.assessment) throw new AppError(409, 'EMPTY_RECORD', 'Write the complaint or the assessment first');
      await tx.encounters.update({ where: { id }, data: { status: 'signed', signed_by: ctx.userId, signed_at: new Date() } });
      await audit(tx, ctx, 'encounter.sign', 'encounter', id);
      return { id };
    });
  }

  addendum(ctx: TenantContext, id: string, input: Addendum) {
    return this.run(ctx, async (tx, doctor) => {
      const encounter = await this.own(tx, doctor, id);
      if (encounter.status !== 'signed') throw badState('Edit the draft instead');
      await tx.encounter_addenda.create({
        data: { tenant_id: ctx.tenantId, encounter_id: id, note: input.note, reason: input.reason, created_by: ctx.userId },
      });
      await audit(tx, ctx, 'encounter.addendum', 'encounter', id);
      return { id };
    });
  }

  /** Writes the draft. After signing, writing again starts a replacement and leaves the signed one in force. */
  prescribe(ctx: TenantContext, encounterId: string, input: Prescription) {
    return this.run(ctx, async (tx, doctor) => {
      await this.own(tx, doctor, encounterId);
      const draft = await tx.prescriptions.findFirst({ where: { encounter_id: encounterId, status: 'draft' } });
      const id = draft?.id ?? (await tx.prescriptions.create({ data: { tenant_id: ctx.tenantId, encounter_id: encounterId } })).id;
      await tx.prescriptions.update({ where: { id }, data: { advice: input.advice } });
      await tx.prescription_items.deleteMany({ where: { prescription_id: id } });
      await tx.prescription_items.createMany({
        data: input.items.map((i, n) => ({ ...i, tenant_id: ctx.tenantId, prescription_id: id, sort_order: n })),
      });
      await audit(tx, ctx, 'prescription.save', 'prescription', id);
      return { id };
    });
  }

  signPrescription(ctx: TenantContext, id: string, seen: string) {
    return this.run(ctx, async (tx, doctor) => {
      const found = await tx.prescriptions.findFirst({ where: { id }, select: { encounter_id: true } });
      if (!found) throw notFound();
      const encounter = await this.own(tx, doctor, found.encounter_id);
      const draft = await tx.prescriptions.findFirstOrThrow({ where: { id }, include: withItems });
      if (draft.status !== 'draft') throw badState('Already signed');
      if (digest(contentOf(draft)) !== seen) throw changed();
      if (!draft.advice && draft.prescription_items.length === 0) throw new AppError(409, 'EMPTY_RECORD', 'Add a medicine or advice first');
      const patient = await tx.patients.findFirstOrThrow({ where: { id: encounter.patient_id } });
      await tx.prescriptions.updateMany({ where: { encounter_id: encounter.id, status: 'signed' }, data: { status: 'superseded' } });
      await tx.prescriptions.update({
        where: { id },
        data: {
          status: 'signed', signed_by: ctx.userId, signed_at: new Date(),
          signed_header: {
            doctor: doctor.name, specialty: doctor.specialty, qualifications: doctor.qualifications, registrationNumber: doctor.registration_number,
            patient: patient.name_bn ?? patient.name_en, patientNumber: patient.patient_number, sex: patient.sex, dateOfBirth: day(patient.date_of_birth),
          },
        },
      });
      await audit(tx, ctx, 'prescription.sign', 'prescription', id);
      return { id };
    });
  }
}
