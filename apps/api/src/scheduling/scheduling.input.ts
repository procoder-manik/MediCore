import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const capacity = z.coerce.number().int().min(1).max(500);
const reason = z.string().trim().max(200).transform((v) => v || null).default(null);
const window = <T extends z.ZodType<{ startTime: string; endTime: string }>>(schema: T) =>
  schema.refine((s) => s.endTime > s.startTime, { path: ['endTime'] });

export const schedule = window(z.object({ doctorId: z.uuid(), weekday: z.coerce.number().int().min(0).max(6), startTime: time, endTime: time, capacity }));
export const session = window(z.object({ doctorId: z.uuid(), date: z.iso.date(), startTime: time, endTime: time, capacity }));
export const day = z.object({ date: z.iso.date() });
export const sessionStatus = z
  .object({ status: z.enum(['open', 'closed', 'cancelled']), reason })
  .refine((s) => s.status !== 'cancelled' || s.reason, { path: ['reason'] });
export const booking = z.object({ sessionId: z.uuid(), patientId: z.uuid(), reason });
export const appointmentStatus = z
  .object({ status: z.enum(['checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show']), reason })
  .refine((s) => s.status !== 'cancelled' || s.reason, { path: ['reason'] });

export type Schedule = z.infer<typeof schedule>;
export type Session = z.infer<typeof session>;
export type SessionStatus = z.infer<typeof sessionStatus>;
export type Booking = z.infer<typeof booking>;
export type AppointmentStatus = z.infer<typeof appointmentStatus>;

/** Bangladesh has no daylight saving, so the offset is fixed. */
export const dhakaInstant = (date: string, clock: string) => new Date(`${date}T${clock}:00+06:00`);
