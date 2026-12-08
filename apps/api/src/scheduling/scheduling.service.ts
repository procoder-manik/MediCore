import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { RateLimit } from '../common/rate-limit.js';
import { todayInDhaka } from '../patients/patients.input.js';
import { visiblePatients } from '../patients/visibility.js';
import { type AppointmentStatus, type Booking, dhakaInstant, type Schedule, type Session, type SessionStatus } from './scheduling.input.js';

const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found`);
const clock = (value: Date) => value.toISOString().slice(11, 16);

/** Chambers, serials and the queue. Everything here belongs to one branch. */
@Injectable()
export class SchedulingService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(RateLimit) private readonly rateLimit: RateLimit,
  ) {}

  /** RLS limits every query to the active branch; an owner viewing all branches has to pick one. */
  private branch(ctx: TenantContext): string {
    if (!ctx.branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
    return ctx.branchId;
  }

  private run<T>(ctx: TenantContext, work: (tx: Tx, branchId: string) => Promise<T>) {
    const branchId = this.branch(ctx);
    return this.db.run({ ...ctx, branchIds: branchId }, (tx) => work(tx, branchId));
  }

  private async activeDoctor(tx: Tx, id: string) {
    const doctor = await tx.doctors.findFirst({ where: { id, is_active: true } });
    if (!doctor) throw new AppError(400, 'VALIDATION', 'Unknown or inactive doctor', ['doctorId']);
    return doctor;
  }

  schedules(ctx: TenantContext) {
    return this.run(ctx, async (tx, branchId) =>
      (await tx.doctor_schedules.findMany({
        where: { branch_id: branchId, is_active: true },
        include: { doctors: { select: { name: true } } },
        orderBy: [{ weekday: 'asc' }, { start_time: 'asc' }],
      })).map((s) => ({
        id: s.id, doctorId: s.doctor_id, doctor: s.doctors.name, weekday: s.weekday,
        startTime: clock(s.start_time), endTime: clock(s.end_time), capacity: s.capacity,
      })),
    );
  }

  addSchedule(ctx: TenantContext, input: Schedule) {
    return this.run(ctx, async (tx, branchId) => {
      await this.activeDoctor(tx, input.doctorId);
      const row = await tx.doctor_schedules.create({
        data: {
          tenant_id: ctx.tenantId, branch_id: branchId, doctor_id: input.doctorId, weekday: input.weekday,
          start_time: new Date(`1970-01-01T${input.startTime}:00Z`), end_time: new Date(`1970-01-01T${input.endTime}:00Z`), capacity: input.capacity,
        },
      });
      await audit(tx, ctx, 'schedule.create', 'doctor_schedule', row.id);
      return { id: row.id };
    });
  }

  removeSchedule(ctx: TenantContext, id: string) {
    return this.run(ctx, async (tx) => {
      const done = await tx.doctor_schedules.updateMany({ where: { id, is_active: true }, data: { is_active: false } });
      if (!done.count) throw notFound('Schedule');
      await audit(tx, ctx, 'schedule.remove', 'doctor_schedule', id);
      return { id };
    });
  }

  sessions(ctx: TenantContext, date: string) {
    return this.run(ctx, async (tx) =>
      (await tx.doctor_sessions.findMany({
        where: { session_date: new Date(date) },
        include: { doctors: { select: { name: true } }, _count: { select: { appointments: { where: { status: { not: 'cancelled' } } } } } },
        orderBy: { starts_at: 'asc' },
      })).map((s) => ({
        id: s.id, doctor: s.doctors.name, date, startsAt: s.starts_at, endsAt: s.ends_at,
        capacity: s.capacity, booked: s._count.appointments, status: s.status,
      })),
    );
  }

  private async insertSession(tx: Tx, ctx: TenantContext, branchId: string, input: Session) {
    const startsAt = dhakaInstant(input.date, input.startTime);
    // A doctor cannot sit in two places at the same start time. createMany with skipDuplicates keeps the transaction usable.
    const made = await tx.doctor_sessions.createManyAndReturn({
      data: [{
        tenant_id: ctx.tenantId, branch_id: branchId, doctor_id: input.doctorId, session_date: new Date(input.date),
        starts_at: startsAt, ends_at: dhakaInstant(input.date, input.endTime), capacity: input.capacity,
      }],
      skipDuplicates: true,
    });
    if (made[0]) await audit(tx, ctx, 'session.create', 'doctor_session', made[0].id);
    return made[0]?.id;
  }

  addSession(ctx: TenantContext, input: Session) {
    if (input.date < todayInDhaka()) throw new AppError(400, 'VALIDATION', 'The date has passed', ['date']);
    return this.run(ctx, async (tx, branchId) => {
      await this.activeDoctor(tx, input.doctorId);
      const id = await this.insertSession(tx, ctx, branchId, input);
      if (!id) throw new AppError(409, 'SESSION_TAKEN', 'This doctor already has a session at that time');
      return { id };
    });
  }

  /** Opens the day's chambers from the weekly schedule. Safe to repeat. */
  generate(ctx: TenantContext, date: string) {
    if (date < todayInDhaka()) throw new AppError(400, 'VALIDATION', 'The date has passed', ['date']);
    return this.run(ctx, async (tx, branchId) => {
      const rows = await tx.doctor_schedules.findMany({
        where: { branch_id: branchId, is_active: true, weekday: new Date(date).getUTCDay(), doctors: { is_active: true } },
      });
      let created = 0;
      for (const s of rows) {
        const id = await this.insertSession(tx, ctx, branchId, {
          doctorId: s.doctor_id, date, startTime: clock(s.start_time), endTime: clock(s.end_time), capacity: s.capacity,
        });
        if (id) created++;
      }
      return { created };
    });
  }

  /** Row lock, so status changes and bookings of one session happen one after another. */
  private async lockSession(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT 1 FROM doctor_sessions WHERE id = ${id}::uuid FOR UPDATE`;
    const session = await tx.doctor_sessions.findFirst({ where: { id } });
    if (!session) throw notFound('Session');
    return session;
  }

  setSessionStatus(ctx: TenantContext, id: string, input: SessionStatus) {
    return this.run(ctx, async (tx) => {
      const session = await this.lockSession(tx, id);
      if (session.status === 'cancelled') throw new AppError(409, 'BAD_STATE', 'A cancelled session cannot change');
      if (input.status === 'cancelled') {
        if (await tx.appointments.count({ where: { session_id: id, status: { in: ['in_consultation', 'completed'] } } })) {
          throw new AppError(409, 'BAD_STATE', 'Patients have already been seen; close the session instead');
        }
        await tx.appointments.updateMany({
          where: { session_id: id, status: { in: ['booked', 'checked_in'] } },
          data: { status: 'cancelled', cancel_reason: input.reason },
        });
      }
      await tx.doctor_sessions.update({ where: { id }, data: { status: input.status } });
      await audit(tx, ctx, `session.${input.status}`, 'doctor_session', id);
      return { id, status: input.status };
    });
  }

  appointments(ctx: TenantContext, sessionId: string) {
    return this.run(ctx, async (tx) => {
      if (!(await tx.doctor_sessions.count({ where: { id: sessionId } }))) throw notFound('Session');
      const rows = await tx.appointments.findMany({
        where: { session_id: sessionId, patients: visiblePatients(ctx) },
        include: { patients: { select: { patient_number: true, name_en: true, name_bn: true } } },
        orderBy: { serial_no: 'asc' },
      });
      return rows.map((a) => ({
        id: a.id, serial: a.serial_no, status: a.status, reason: a.reason, cancelReason: a.cancel_reason,
        patientId: a.patient_id, patientNumber: a.patients.patient_number, name: a.patients.name_bn ?? a.patients.name_en,
      }));
    });
  }

  /** The database trigger assigns the serial and enforces capacity under concurrency. */
  async book(ctx: TenantContext, input: Booking) {
    try {
      return await this.run(ctx, async (tx, branchId) => {
        const session = await this.lockSession(tx, input.sessionId);
        if (session.status !== 'open' || session.ends_at <= new Date()) throw new AppError(409, 'SESSION_CLOSED', 'This session is not open for booking');
        if (!(await tx.patients.count({ where: { id: input.patientId, merged_into_id: null } }))) throw notFound('Patient');
        if (await tx.appointments.count({ where: { session_id: session.id, patient_id: input.patientId, status: { not: 'cancelled' } } })) {
          throw new AppError(409, 'ALREADY_BOOKED', 'This patient already has a serial here');
        }
        const row = await tx.appointments.create({
          data: { tenant_id: ctx.tenantId, branch_id: branchId, session_id: session.id, patient_id: input.patientId, reason: input.reason, created_by: ctx.userId },
        });
        await audit(tx, ctx, 'appointment.book', 'appointment', row.id);
        return { id: row.id, serial: row.serial_no };
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('session is full')) throw new AppError(409, 'SESSION_FULL', 'The session is full');
      throw error;
    }
  }

  setAppointmentStatus(ctx: TenantContext, id: string, input: AppointmentStatus) {
    const seeing = input.status === 'in_consultation' || input.status === 'completed';
    const allowed = ctx.isOwner || ctx.permissions.has('appointment.manage') || (seeing && ctx.permissions.has('clinical.sign'));
    if (!allowed) throw new AppError(403, 'FORBIDDEN', 'You do not have permission');

    return this.run(ctx, async (tx) => {
      const found = await tx.appointments.findFirst({ where: { id } });
      if (!found) throw notFound('Appointment');
      const session = await this.lockSession(tx, found.session_id);
      const current = await tx.appointments.findFirstOrThrow({ where: { id } });
      if (!ctx.isOwner && !ctx.permissions.has('appointment.manage') &&
        !(await tx.doctors.count({ where: { id: session.doctor_id, user_id: ctx.userId } }))) {
        throw new AppError(403, 'FORBIDDEN', 'This is another doctor’s patient');
      }

      const moves: Record<string, string[]> = {
        booked: ['checked_in', 'cancelled', 'no_show'], checked_in: ['in_consultation', 'cancelled'], in_consultation: ['completed'],
      };
      if (!moves[current.status]?.includes(input.status)) throw new AppError(409, 'BAD_STATE', 'That step is not possible from the current state');
      const date = session.session_date.toISOString().slice(0, 10);
      if (input.status !== 'cancelled' && date > todayInDhaka()) throw new AppError(409, 'BAD_STATE', 'The session day has not come');
      if (input.status === 'in_consultation' && (await tx.appointments.count({ where: { session_id: session.id, status: 'in_consultation' } }))) {
        throw new AppError(409, 'DOCTOR_BUSY', 'Finish the current patient first');
      }

      await tx.appointments.update({
        where: { id }, data: { status: input.status, ...(input.status === 'cancelled' ? { cancel_reason: input.reason } : {}) },
      });
      await audit(tx, ctx, `appointment.${input.status}`, 'appointment', id);
      return { id, status: input.status };
    });
  }

  /**
   * The waiting room screen. No sign-in: the address holds three random ids that only staff of the branch see,
   * and the answer carries serial numbers and the doctor's name, never anything about a patient.
   */
  async display(tenantId: string, branchId: string, sessionId: string) {
    await this.rateLimit.hit(`queue-display:${sessionId}`, 2000);
    return this.db.run({ tenantId, branchIds: branchId }, async (tx) => {
      const session = await tx.doctor_sessions.findFirst({
        where: { id: sessionId, session_date: new Date(todayInDhaka()), status: { not: 'cancelled' } },
        include: { doctors: { select: { name: true } }, appointments: { select: { serial_no: true, status: true }, orderBy: { serial_no: 'asc' } } },
      });
      if (!session) throw notFound('Queue');
      const serials = (status: string) => session.appointments.filter((a) => a.status === status).map((a) => a.serial_no);
      return { doctor: session.doctors.name, current: serials('in_consultation')[0] ?? null, waiting: serials('checked_in').slice(0, 5) };
    });
  }
}
