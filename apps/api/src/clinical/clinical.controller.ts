import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { todayInDhaka } from '../patients/patients.input.js';
import { ClinicalService } from './clinical.service.js';

const optional = (max: number) => z.string().trim().max(max).transform((v) => v || null).default(null);
const required = (max: number) => z.string().trim().min(1).max(max);
// Recorded as written; the system does not judge a vital sign.
const note = z.object({
  chiefComplaint: optional(2000),
  history: optional(4000),
  examination: optional(4000),
  assessment: optional(4000),
  plan: optional(4000),
  followUpDate: z.union([z.literal(''), z.iso.date()]).transform((v) => v || null).default(null),
  vitals: z.object({
    bloodPressure: optional(20), pulse: optional(20), temperature: optional(20), weight: optional(20), spo2: optional(20),
  }).prefault({}),
});
const prescription = z.object({
  advice: optional(2000),
  items: z.array(z.object({
    medicine: required(200), strength: optional(60), dose: required(60), route: optional(60),
    frequency: required(60), duration: required(60), instructions: optional(200),
  })).max(40),
});
const sign = z.object({ seen: z.string().max(64) });
const addendum = z.object({ note: required(4000), reason: required(200) });
const start = z.object({ appointmentId: z.uuid() });

export type Note = z.infer<typeof note>;
export type Prescription = z.infer<typeof prescription>;
export type Addendum = z.infer<typeof addendum>;

// Clinical records open only to a signed-in doctor; the service checks that, ownership is not enough.
@InTenant()
@Controller()
export class ClinicalController {
  constructor(@Inject(ClinicalService) private readonly clinical: ClinicalService) {}

  @Get('clinic/queue')
  queue(@Tenant() ctx: TenantContext, @Query('date') date?: string) {
    return this.clinical.queue(ctx, parse(z.iso.date(), date ?? todayInDhaka()));
  }

  @Post('encounters')
  @HttpCode(200)
  start(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.clinical.start(ctx, parse(start, body).appointmentId);
  }

  @Get('encounters/:id')
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.clinical.get(ctx, id);
  }

  @Put('encounters/:id')
  save(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clinical.save(ctx, id, parse(note, body));
  }

  @Post('encounters/:id/sign')
  @HttpCode(200)
  sign(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clinical.sign(ctx, id, parse(sign, body).seen);
  }

  @Post('encounters/:id/addenda')
  @HttpCode(200)
  addendum(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clinical.addendum(ctx, id, parse(addendum, body));
  }

  @Put('encounters/:id/prescription')
  prescribe(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clinical.prescribe(ctx, id, parse(prescription, body));
  }

  @Post('prescriptions/:id/sign')
  @HttpCode(200)
  signPrescription(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clinical.signPrescription(ctx, id, parse(sign, body).seen);
  }
}
