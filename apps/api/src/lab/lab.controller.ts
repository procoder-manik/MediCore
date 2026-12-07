import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Requires, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { LabService } from './lab.service.js';

const reason = z.string().trim().max(200).transform((v) => v || null).default(null);
const sample = z.object({ status: z.enum(['collected', 'received', 'rejected']), reason });
const values = z.object({
  values: z.array(z.object({ parameterId: z.uuid(), value: z.string().trim().min(1).max(500) })).min(1).max(100),
});
const move = z.object({ to: z.enum(['submitted', 'verified', 'approved', 'draft']), seen: z.string().max(64), reason });
const ack = z.object({ notifiedPerson: z.string().trim().min(2).max(120), outcome: z.string().trim().min(2).max(300) });

export type SampleChange = z.infer<typeof sample>;
export type Values = z.infer<typeof values>['values'];
export type Move = z.infer<typeof move>;
export type Ack = z.infer<typeof ack>;

@Controller('lab')
export class LabController {
  constructor(@Inject(LabService) private readonly lab: LabService) {}

  // Any laboratory permission may look; checked in the service.
  @InTenant()
  @Get('worklist')
  worklist(@Tenant() ctx: TenantContext, @Query('q') q?: string) {
    return this.lab.worklist(ctx, String(q ?? '').trim().slice(0, 40));
  }

  @InTenant()
  @Get('items/:id')
  item(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.lab.item(ctx, id);
  }

  @Requires('sample.process')
  @Put('samples/:id/status')
  sample(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.lab.moveSample(ctx, id, parse(sample, body));
  }

  @Requires('result.enter')
  @Put('items/:id/result')
  enter(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.lab.enter(ctx, id, parse(values, body).values);
  }

  // Who may take each step is checked in the service: approval is never implied by ownership.
  @InTenant()
  @Post('items/:id/result/status')
  @HttpCode(200)
  move(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.lab.move(ctx, id, parse(move, body));
  }

  @InTenant()
  @Post('items/:id/critical-ack')
  @HttpCode(200)
  acknowledge(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.lab.acknowledge(ctx, id, parse(ack, body));
  }
}
