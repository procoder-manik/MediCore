import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { Requires, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { registration, search, update } from './patients.input.js';
import { PatientsService } from './patients.service.js';

@Controller('patients')
export class PatientsController {
  constructor(@Inject(PatientsService) private readonly patients: PatientsService) {}

  @Requires('patient.read')
  @Post('search')
  @HttpCode(200)
  search(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    const { q, page } = parse(search, body);
    return this.patients.search(ctx, q, page);
  }

  @Requires('patient.write')
  @Post()
  @HttpCode(200) // may answer with possible duplicates instead of creating
  register(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.patients.register(ctx, parse(registration, body));
  }

  @Requires('patient.read')
  @Get(':id')
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.patients.get(ctx, id);
  }

  @Requires('patient.write')
  @Put(':id')
  update(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.patients.update(ctx, id, parse(update, body));
  }
}
