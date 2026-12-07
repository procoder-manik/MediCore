import type { Tx } from '../common/db.js';
import { paisa, share, taka } from '../common/money.js';

/** Percent of what was really billed for each test: the discount is spread over the tests pro rata. */
export async function earnCommission(tx: Tx, tenantId: string, orderId: string) {
  const order = await tx.lab_orders.findUniqueOrThrow({
    where: { id: orderId },
    include: { invoices: true, lab_order_items: { include: { tests: { select: { department_id: true } } }, orderBy: { id: 'asc' } } },
  });
  if (!order.referrer_id) return;
  const rules = await tx.$queryRaw<{ department_id: string | null; percent: string }[]>`
    SELECT department_id, percent::text FROM commission_rules
    WHERE referrer_id = ${order.referrer_id}::uuid AND effective_from <= (now() AT TIME ZONE 'Asia/Dhaka')::date
    ORDER BY effective_from DESC`;
  const billed = share(paisa(order.invoices[0]!.total!), order.lab_order_items.map((i) => paisa(i.price)));
  const data = order.lab_order_items.flatMap((item, n) => {
    // The department's own rate wins over the referrer's general one. Percent in hundredths.
    const rule = rules.find((r) => r.department_id === item.tests.department_id) ?? rules.find((r) => r.department_id === null);
    const amount = rule ? Math.round((billed[n]! * paisa(rule.percent)) / 10_000) : 0;
    return amount ? [{ tenant_id: tenantId, referrer_id: order.referrer_id!, order_item_id: item.id, amount: taka(amount) }] : [];
  });
  if (data.length) await tx.commission_entries.createMany({ data });
}

/**
 * Brings the ledger in line with the bill after a refund, a new payment or a void:
 * money that was refunded and is still unpaid takes its share of the commission back.
 * The caller holds the invoice lock. Entries without a reason are the originals.
 */
export async function syncCommission(tx: Tx, tenantId: string, orderId: string, reason: string) {
  const entries = await tx.commission_entries.findMany({ where: { lab_order_items: { order_id: orderId } } });
  if (!entries.length) return;
  const [bill] = await tx.$queryRaw<{ status: string; total: string; refunded: string; due: string }[]>`
    SELECT b.status, b.total::text, b.refunded::text, b.due::text
    FROM invoices i JOIN invoice_balances b ON b.invoice_id = i.id WHERE i.order_id = ${orderId}::uuid`;
  const total = paisa(bill!.total);
  const lost = bill!.status === 'void' ? total : Math.min(paisa(bill!.refunded), paisa(bill!.due));
  const signed = (value: { toString(): string }) => (value.toString().startsWith('-') ? -paisa(value.toString().slice(1)) : paisa(value));

  for (const original of entries.filter((e) => e.reason === null)) {
    const now = entries.filter((e) => e.order_item_id === original.order_item_id).reduce((sum, e) => sum + signed(e.amount), 0);
    const target = total ? Math.round((paisa(original.amount) * (total - lost)) / total) : 0;
    const change = target - now;
    if (!change) continue;
    await tx.commission_entries.createMany({
      data: [{
        tenant_id: tenantId, referrer_id: original.referrer_id, order_item_id: original.order_item_id,
        amount: `${change < 0 ? '-' : ''}${taka(Math.abs(change))}`, reason,
      }],
    });
  }
}
