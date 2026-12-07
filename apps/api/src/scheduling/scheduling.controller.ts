import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Public, Requires, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { appointmentStatus, booking, day, schedule, session, sessionStatus } from './scheduling.input.js';
import { SchedulingService } from './scheduling.service.js';

@Controller()
export class SchedulingController {
  constructor(@Inject(SchedulingService) private readonly scheduling: SchedulingService) {}

  @Requires('patient.read')
  @Get('schedules')
  schedules(@Tenant() ctx: TenantContext) {
    return this.scheduling.schedules(ctx);
  }

  @Requires('settings.manage')
  @Post('schedules')
  addSchedule(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.scheduling.addSchedule(ctx, parse(schedule, body));
  }

  @Requires('settings.manage')
  @Put('schedules/:id/remove')
  removeSchedule(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.scheduling.removeSchedule(ctx, id);
  }

  @Requires('patient.read')
  @Get('doctor-sessions')
  sessions(@Tenant() ctx: TenantContext, @Query() query: unknown) {
    return this.scheduling.sessions(ctx, parse(day, query).date);
  }

  @Requires('appointment.manage')
  @Post('doctor-sessions')
  addSession(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.scheduling.addSession(ctx, parse(session, body));
  }

  @Requires('appointment.manage')
  @Post('doctor-sessions/generate')
  @HttpCode(200)
  generate(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.scheduling.generate(ctx, parse(day, body).date);
  }

  @Requires('appointment.manage')
  @Put('doctor-sessions/:id/status')
  sessionStatus(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.scheduling.setSessionStatus(ctx, id, parse(sessionStatus, body));
  }

  @Requires('patient.read')
  @Get('doctor-sessions/:id/appointments')
  appointments(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.scheduling.appointments(ctx, id);
  }

  @Requires('appointment.manage')
  @Post('appointments')
  book(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.scheduling.book(ctx, parse(booking, body));
  }

  // Which steps each role may take is checked in the service: doctors start and finish a consultation.
  @Requires('patient.read')
  @Put('appointments/:id/status')
  appointmentStatus(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.scheduling.setAppointmentStatus(ctx, id, parse(appointmentStatus, body));
  }

  @Public()
  @Get('public/queue/:tenantId/:branchId/:sessionId')
  display(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.scheduling.display(tenantId, branchId, sessionId);
  }
}
