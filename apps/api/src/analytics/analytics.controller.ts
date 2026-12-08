import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { todayInDhaka } from '../patients/patients.input.js';
import { AnalyticsService } from './analytics.service.js';

const range = z
  .object({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .transform((r) => ({ from: r.from ?? r.to ?? todayInDhaka(), to: r.to ?? r.from ?? todayInDhaka() }))
  .refine((r) => r.from <= r.to && Date.parse(r.to) - Date.parse(r.from) <= 366 * 86_400_000, { path: ['to'] });
const rule = z.object({
  referrerId: z.uuid(),
  departmentId: z.union([z.literal(''), z.uuid()]).transform((v) => v || null).default(null),
  percent: z.string().trim().regex(/^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/),
  effectiveFrom: z.iso.date(),
});
const kind = z.enum(['collections', 'dues', 'commission']);
const auditQuery = z
  .object({ area: z.string().regex(/^[a-z_]{1,30}$/).optional(), after: z.uuid().optional() })
  .and(range);

export type Range = z.infer<typeof range>;
export type RuleInput = z.infer<typeof rule>;
export type ExportKind = z.infer<typeof kind>;
export type AuditQuery = z.infer<typeof auditQuery>;

// Who may see money figures is checked in the service.
@Controller()
export class AnalyticsController {
  constructor(@Inject(AnalyticsService) private readonly analytics: AnalyticsService) {}

  @InTenant()
  @Get('dashboard')
  dashboard(@Tenant() ctx: TenantContext, @Query() query: unknown) {
    return this.analytics.dashboard(ctx, parse(range, query));
  }

  @InTenant()
  @Get('audit-events')
  auditEvents(@Tenant() ctx: TenantContext, @Query() query: unknown) {
    return this.analytics.auditEvents(ctx, parse(auditQuery, query));
  }

  @InTenant()
  @Get('commission')
  commission(@Tenant() ctx: TenantContext, @Query() query: unknown) {
    return this.analytics.commission(ctx, parse(range, query));
  }

  @InTenant()
  @Post('commission-rules')
  @HttpCode(200)
  addRule(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.analytics.addRule(ctx, parse(rule, body));
  }

  @InTenant()
  @Get('exports/:kind')
  async export(@Tenant() ctx: TenantContext, @Param('kind') name: string, @Query() query: unknown) {
    const which = parse(kind, name);
    const body = Buffer.from(await this.analytics.export(ctx, which, parse(range, query)), 'utf8');
    return new StreamableFile(body, { type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${which}.csv"`, length: body.length });
  }

  @InTenant()
  @Post('notifications/:id/retry')
  @HttpCode(200)
  retry(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.analytics.retry(ctx, id);
  }
}
