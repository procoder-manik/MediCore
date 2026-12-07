import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Requires, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { DirectoryService } from './directory.service.js';

const optional = (max: number) => z.string().trim().max(max).transform((v) => v || null).default(null);
const department = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,12}$/),
  nameEn: z.string().trim().min(2).max(120),
  nameBn: optional(120),
});
const doctor = z.object({
  name: z.string().trim().min(2).max(120),
  specialty: optional(120),
  qualifications: optional(200),
  registrationNumber: optional(60),
  // A string, so money never passes through floating point.
  consultationFee: z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/),
  isActive: z.boolean().default(true),
});

// Empty unlinks.
const account = z.object({ email: z.union([z.literal(''), z.email().max(254)]) });

export type Department = z.infer<typeof department>;
export type Doctor = z.infer<typeof doctor>;

/** Departments and doctors belong to the organization. Any member may look; changes need settings.manage. */
@Controller()
export class DirectoryController {
  constructor(@Inject(DirectoryService) private readonly directory: DirectoryService) {}

  @InTenant()
  @Get('departments')
  departments(@Tenant() ctx: TenantContext) {
    return this.directory.departments(ctx);
  }

  @Requires('settings.manage')
  @Post('departments')
  addDepartment(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.directory.addDepartment(ctx, parse(department, body));
  }

  @InTenant()
  @Get('doctors')
  doctors(@Tenant() ctx: TenantContext) {
    return this.directory.doctors(ctx);
  }

  @Requires('settings.manage')
  @Post('doctors')
  addDoctor(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.directory.addDoctor(ctx, parse(doctor, body));
  }

  @Requires('settings.manage')
  @Put('doctors/:id')
  updateDoctor(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.directory.updateDoctor(ctx, id, parse(doctor, body));
  }

  @Requires('settings.manage')
  @Put('doctors/:id/account')
  linkAccount(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.directory.linkAccount(ctx, id, parse(account, body).email.toLowerCase());
  }
}
