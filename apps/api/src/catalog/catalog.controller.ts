import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Requires, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { amount } from '../common/money.js';
import { CatalogService } from './catalog.service.js';

const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,16}$/);
const name = z.string().trim().min(2).max(160);
const optional = (max: number) => z.string().trim().max(max).transform((v) => v || null).default(null);

const test = z.object({
  code,
  nameEn: name,
  nameBn: optional(160),
  departmentId: z.uuid(),
  specimen: z.string().trim().min(2).max(60),
  preparation: optional(300),
  turnaroundHours: z.union([z.literal(''), z.coerce.number().int().min(1).max(2000)]).transform((v) => (v === '' ? null : v)).default(null),
  price: amount,
  isActive: z.boolean().default(true),
});
const pack = z.object({
  code,
  nameEn: name,
  nameBn: optional(160),
  price: amount,
  testIds: z.array(z.uuid()).min(1).max(100).refine((ids) => new Set(ids).size === ids.length),
  isActive: z.boolean().default(true),
});
const branchPrice = z.object({ price: z.union([amount, z.null()]) });
const referrer = z.object({
  kind: z.enum(['doctor', 'agent', 'organization']),
  name,
  phone: optional(30),
});

export type TestInput = z.infer<typeof test>;
export type PackageInput = z.infer<typeof pack>;
export type ReferrerInput = z.infer<typeof referrer>;

/** The catalogue belongs to the organization; a branch may override a test's price. */
@Controller()
export class CatalogController {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}

  @InTenant()
  @Get('catalog/tests')
  tests(@Tenant() ctx: TenantContext) {
    return this.catalog.tests(ctx);
  }

  @Requires('catalog.manage')
  @Post('catalog/tests')
  addTest(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.catalog.saveTest(ctx, null, parse(test, body));
  }

  @Requires('catalog.manage')
  @Put('catalog/tests/:id')
  updateTest(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.catalog.saveTest(ctx, id, parse(test, body));
  }

  @Requires('catalog.manage')
  @Put('catalog/tests/:id/branch-price')
  branchPrice(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.catalog.setBranchPrice(ctx, id, parse(branchPrice, body).price);
  }

  @InTenant()
  @Get('catalog/packages')
  packages(@Tenant() ctx: TenantContext) {
    return this.catalog.packages(ctx);
  }

  @Requires('catalog.manage')
  @Post('catalog/packages')
  addPackage(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.catalog.savePackage(ctx, null, parse(pack, body));
  }

  @Requires('catalog.manage')
  @Put('catalog/packages/:id')
  updatePackage(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.catalog.savePackage(ctx, id, parse(pack, body));
  }

  @InTenant()
  @Get('referrers')
  referrers(@Tenant() ctx: TenantContext) {
    return this.catalog.referrers(ctx);
  }

  @Requires('catalog.manage')
  @Post('referrers')
  addReferrer(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.catalog.addReferrer(ctx, parse(referrer, body));
  }
}
