import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { ReportsService } from './reports.service.js';

const reason = z.string().trim().min(3).max(200);
const publish = z.object({ lang: z.enum(['bn', 'en']).default('bn'), reason: reason.optional() });

export type PublishInput = z.infer<typeof publish>;

export const pdfResponse = (file: { name: string; body: Buffer }) =>
  new StreamableFile(file.body, { type: 'application/pdf', disposition: `attachment; filename="${file.name}.pdf"`, length: file.body.length });

// Each action is checked in the service: publishing and amending are clinical acts that ownership does not imply.
@Controller()
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}

  @InTenant()
  @Get('lab/orders/:id/reports')
  list(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.list(ctx, id);
  }

  @InTenant()
  @Post('lab/orders/:id/reports')
  @HttpCode(200)
  publish(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.reports.publish(ctx, id, parse(publish, body ?? {}));
  }

  @InTenant()
  @Post('lab/items/:id/amend')
  @HttpCode(200)
  amend(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.reports.amend(ctx, id, parse(z.object({ reason }), body).reason);
  }

  @InTenant()
  @Post('reports/:id/revoke')
  @HttpCode(200)
  revoke(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.reports.revoke(ctx, id, parse(z.object({ reason }), body).reason);
  }

  @InTenant()
  @Post('reports/:id/release')
  @HttpCode(200)
  release(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.reports.release(ctx, id, parse(z.object({ reason }), body).reason);
  }

  @InTenant()
  @Get('reports/:id/download')
  async download(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return pdfResponse(await this.reports.download(ctx, id));
  }
}
