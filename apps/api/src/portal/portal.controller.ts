import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentSession, Requires, type Session, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { pdfResponse } from '../reports/reports.controller.js';
import { PortalService } from './portal.service.js';

const invite = z.object({ relationship: z.enum(['self', 'guardian', 'authorized']) });

@Controller()
export class PortalController {
  constructor(@Inject(PortalService) private readonly portal: PortalService) {}

  /** The desk has the person in front of them; the link goes to the phone on the patient record. */
  @Requires('patient.write')
  @Post('patients/:id/portal')
  @HttpCode(200)
  invite(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.portal.invite(ctx, id, parse(invite, body).relationship);
  }

  // Portal routes need only a session; what it may see comes from the verified patient links.
  @Get('portal')
  overview(@CurrentSession() session: Session) {
    return this.portal.overview(session);
  }

  @Get('portal/reports/:tenantId/:id/download')
  async download(@CurrentSession() session: Session, @Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return pdfResponse(await this.portal.download(session, tenantId, id));
  }
}
