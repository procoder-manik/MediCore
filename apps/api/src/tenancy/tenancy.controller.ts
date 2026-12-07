import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Requires, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { TenancyService } from './tenancy.service.js';

const branch = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,12}$/),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
});
const invitation = z.object({
  email: z.email().max(200),
  fullName: z.string().trim().min(2).max(120),
  branchId: z.uuid(),
  role: z.string().max(40),
});

@Controller()
export class TenancyController {
  constructor(@Inject(TenancyService) private readonly tenancy: TenancyService) {}

  @InTenant()
  @Get('context')
  context(@Tenant() ctx: TenantContext) {
    return this.tenancy.context(ctx);
  }

  @InTenant() // owner only, checked in the service
  @Post('branches')
  createBranch(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.tenancy.createBranch(ctx, parse(branch, body));
  }

  @Requires('staff.manage')
  @Get('staff')
  staff(@Tenant() ctx: TenantContext) {
    return this.tenancy.listStaff(ctx);
  }

  @Requires('staff.manage')
  @Post('staff')
  invite(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.tenancy.invite(ctx, parse(invitation, body));
  }

  @Requires('staff.manage')
  @Put('staff/:id/status')
  status(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.tenancy.setStaffStatus(ctx, id, parse(z.object({ status: z.enum(['active', 'suspended']) }), body).status);
  }
}
