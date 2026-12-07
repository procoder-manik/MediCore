import { z } from 'zod';

const BANGLA_ZERO = '০'.charCodeAt(0);
export const latinDigits = (value: string) => value.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - BANGLA_ZERO));

/** One stored form per number, so search and duplicate checks match: 01XXXXXXXXX for Bangladeshi mobiles. */
export function normalizePhone(value: string): string {
  const digits = latinDigits(value).replace(/[\s()-]/g, '');
  return digits.replace(/^(?:\+?88)(?=01\d{9}$)/, '');
}

/** Today's date in the clinic's timezone, as YYYY-MM-DD. */
export const todayInDhaka = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

const text = (max: number) => z.string().trim().max(max).transform((v) => v || undefined).optional();
const phone = z.string().max(30).transform(normalizePhone).pipe(z.string().regex(/^(\+?\d{6,15})?$/)).transform((v) => v || undefined).optional();

const fields = z.object({
  nameEn: text(120),
  nameBn: text(120),
  phone,
  email: z.union([z.literal(''), z.email().max(200)]).transform((v) => v || undefined).optional(),
  dateOfBirth: z.union([z.literal(''), z.iso.date()]).transform((v) => v || undefined).optional(),
  ageYears: z.union([z.literal(''), z.coerce.number().int().min(0).max(130)]).transform((v) => (v === '' ? undefined : v)).optional(),
  sex: z.enum(['female', 'male', 'other', 'unknown']),
  address: text(300),
  emergencyContactName: text(120),
  emergencyContactPhone: phone,
});

const checked = <T extends z.ZodType<{ nameEn?: string; nameBn?: string; dateOfBirth?: string }>>(schema: T) =>
  schema
    .refine((p) => p.nameEn || p.nameBn, { path: ['nameEn'] })
    .refine((p) => !p.dateOfBirth || (p.dateOfBirth <= todayInDhaka() && p.dateOfBirth >= '1890-01-01'), { path: ['dateOfBirth'] });

export const registration = checked(fields.extend({
  consentRecords: z.boolean().default(false),
  consentSms: z.boolean().default(false),
  /** The person at the desk saw the possible duplicates and says this is someone else. */
  confirmNew: z.boolean().default(false),
}));
export const update = checked(fields);
export const search = z.object({
  q: z.string().trim().max(100).default(''),
  page: z.number().int().min(1).max(1000).default(1),
});

export type Registration = z.infer<typeof registration>;
export type PatientFields = z.infer<typeof update>;
