import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { InTenant, Requires, Tenant, type TenantContext } from '../access/context.js';
import { parse } from '../common/errors.js';
import { amount } from '../common/money.js';
import { BillingService } from './billing.service.js';
import { CashService } from './cash.service.js';

const key = z.uuid();
const reason = z.string().trim().max(200).transform((v) => v || null).default(null);
const ids = z.array(z.uuid()).max(50).default([]);

// No prices or totals here: the server reads them from the catalogue.
const order = z
  .object({
    patientId: z.uuid(),
    testIds: ids,
    packageIds: ids,
    referrerId: z.union([z.literal(''), z.uuid()]).transform((v) => v || null).default(null),
    discount: z.union([z.literal(''), amount]).transform((v) => v || '0').default('0'),
    discountReason: reason,
    idempotencyKey: key,
  })
  .refine((o) => o.testIds.length + o.packageIds.length > 0, { path: ['testIds'] });
const payment = z.object({
  method: z.enum(['cash', 'bank', 'card', 'mfs', 'other']),
  amount: amount.refine((v) => Number(v) > 0),
  reference: reason,
  idempotencyKey: key,
});
const refund = z.object({
  amount: amount.refine((v) => Number(v) > 0),
  reason: z.string().trim().min(3).max(200),
  idempotencyKey: key,
});
const opening = z.object({ openingFloat: amount });
const closing = z.object({ countedCash: amount, reason });
const list = z.object({ q: z.string().trim().max(100).default(''), dueOnly: z.boolean().default(false), page: z.number().int().min(1).max(1000).default(1) });
const voiding = z.object({ reason: z.string().trim().min(3).max(200) });

export type OrderInput = z.infer<typeof order>;
export type PaymentInput = z.infer<typeof payment>;
export type RefundInput = z.infer<typeof refund>;

@Controller()
export class BillingController {
  constructor(
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(CashService) private readonly cash: CashService,
  ) {}

  @Requires('refund.approve')
  @Post('payments/:id/refunds')
  @HttpCode(200)
  refund(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.billing.refund(ctx, id, parse(refund, body));
  }

  @InTenant()
  @Get('cash-sessions')
  sessions(@Tenant() ctx: TenantContext) {
    return this.cash.list(ctx);
  }

  @Requires('payment.take')
  @Post('cash-sessions')
  @HttpCode(200)
  openSession(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.cash.open(ctx, parse(opening, body).openingFloat);
  }

  @InTenant()
  @Post('cash-sessions/:id/close')
  @HttpCode(200)
  closeSession(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(closing, body);
    return this.cash.close(ctx, id, input.countedCash, input.reason);
  }

  @Requires('order.create')
  @Post('orders')
  @HttpCode(200) // a retry returns the same order
  createOrder(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    return this.billing.createOrder(ctx, parse(order, body));
  }

  // The desk (order.create) and the cash counter (payment.take) both read bills; checked in the service.
  @InTenant()
  @Post('invoices/search')
  @HttpCode(200)
  search(@Tenant() ctx: TenantContext, @Body() body: unknown) {
    const { q, dueOnly, page } = parse(list, body);
    return this.billing.search(ctx, q, dueOnly, page);
  }

  @InTenant()
  @Get('invoices/:id')
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.billing.get(ctx, id);
  }

  @Requires('payment.take')
  @Post('invoices/:id/payments')
  @HttpCode(200)
  pay(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.billing.pay(ctx, id, parse(payment, body));
  }

  @Requires('refund.approve')
  @Post('invoices/:id/void')
  @HttpCode(200)
  void(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.billing.void(ctx, id, parse(voiding, body).reason);
  }
}
