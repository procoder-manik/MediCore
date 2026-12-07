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

const bound = z.union([z.literal(''), z.coerce.number()]).transform((v) => (v === '' ? null : v)).default(null);
const parameter = z
  .object({
    code,
    name,
    valueType: z.enum(['numeric', 'text', 'choice']),
    unit: optional(30),
    choices: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  })
  .refine((p) => p.valueType !== 'choice' || p.choices.length > 1, { path: ['choices'] });
const range = z
  .object({
    sex: z.union([z.literal(''), z.enum(['female', 'male'])]).transform((v) => v || null).default(null),
    ageMinDays: z.coerce.number().int().min(0).max(55000).default(0),
    ageMaxDays: z.coerce.number().int().min(0).max(55000).default(55000),
    low: bound,
    high: bound,
    criticalLow: bound,
    criticalHigh: bound,
    textRange: optional(200),
  })
  .refine((r) => r.ageMaxDays >= r.ageMinDays, { path: ['ageMaxDays'] })
  .refine((r) => r.low === null || r.high === null || r.low <= r.high, { path: ['high'] });

export type ParameterInput = z.infer<typeof parameter>;
export type RangeInput = z.infer<typeof range>;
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
  @Get('catalog/tests/:id/parameters')
  parameters(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.parameters(ctx, id);
  }

  @Requires('catalog.manage')
  @Post('catalog/tests/:id/parameters')
  addParameter(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.catalog.addParameter(ctx, id, parse(parameter, body));
  }

  @Requires('catalog.manage')
  @Put('catalog/parameters/:id')
  updateParameter(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.catalog.updateParameter(ctx, id, parse(parameter, body));
  }

  // A reference range is a clinical decision: the service wants the approver role itself, even from the owner.
  @InTenant()
  @Put('catalog/parameters/:id/range')
  setRange(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.catalog.setRange(ctx, id, parse(range, body));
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
