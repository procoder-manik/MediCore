import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db } from '../common/db.js';
import { AppError } from '../common/errors.js';
import type { Prisma } from '../generated/client.js';
import type { Department, Doctor } from './directory.controller.js';

// ponytail: no pagination, a facility has tens of departments and doctors; add it past a few hundred.
const MAX = 500;

const doctorRow = (d: Prisma.doctorsGetPayload<object>) => ({
  id: d.id,
  name: d.name,
  specialty: d.specialty,
  qualifications: d.qualifications,
  registrationNumber: d.registration_number,
  consultationFee: d.consultation_fee.toFixed(2),
  isActive: d.is_active,
});

const doctorColumns = (input: Doctor) => ({
  name: input.name,
  specialty: input.specialty,
  qualifications: input.qualifications,
  registration_number: input.registrationNumber,
  consultation_fee: input.consultationFee,
  is_active: input.isActive,
});

@Injectable()
export class DirectoryService {
  constructor(@Inject(Db) private readonly db: Db) {}

  departments(ctx: TenantContext) {
    return this.db.run(ctx, async (tx) =>
      (await tx.departments.findMany({ orderBy: { code: 'asc' }, take: MAX })).map((d) => ({ id: d.id, code: d.code, nameEn: d.name_en, nameBn: d.name_bn })),
    );
  }

  addDepartment(ctx: TenantContext, input: Department) {
    return this.db.run(ctx, async (tx) => {
      if (await tx.departments.findFirst({ where: { code: input.code } })) throw new AppError(409, 'DUPLICATE', 'This department code is already used');
      const row = await tx.departments.create({ data: { tenant_id: ctx.tenantId, code: input.code, name_en: input.nameEn, name_bn: input.nameBn } });
      await audit(tx, ctx, 'department.create', 'department', row.id, { code: row.code });
      return { id: row.id, code: row.code, nameEn: row.name_en, nameBn: row.name_bn };
    });
  }

  doctors(ctx: TenantContext) {
    return this.db.run(ctx, async (tx) => (await tx.doctors.findMany({ orderBy: { name: 'asc' }, take: MAX })).map(doctorRow));
  }

  addDoctor(ctx: TenantContext, input: Doctor) {
    return this.db.run(ctx, async (tx) => {
      const row = await tx.doctors.create({ data: { tenant_id: ctx.tenantId, ...doctorColumns(input) } });
      await audit(tx, ctx, 'doctor.create', 'doctor', row.id, { fee: input.consultationFee });
      return doctorRow(row);
    });
  }

  updateDoctor(ctx: TenantContext, id: string, input: Doctor) {
    return this.db.run(ctx, async (tx) => {
      const before = await tx.doctors.findFirst({ where: { id } });
      if (!before) throw new AppError(404, 'NOT_FOUND', 'Doctor not found');
      const row = await tx.doctors.update({ where: { id }, data: doctorColumns(input) });
      await audit(tx, ctx, 'doctor.update', 'doctor', id, {
        feeFrom: before.consultation_fee.toFixed(2), feeTo: input.consultationFee, active: String(input.isActive),
      });
      return doctorRow(row);
    });
  }
}
