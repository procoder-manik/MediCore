import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { sha256 } from '../common/crypto.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { latinDigits, todayInDhaka } from '../patients/patients.input.js';
import type { Ack, Move, SampleChange, Values } from './lab.controller.js';
import { flagFor, pickRange, rangeText } from './ranges.js';

const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have permission');
const badState = (message: string) => new AppError(409, 'BAD_STATE', message);
const missing = () => new AppError(404, 'NOT_FOUND', 'Not found');

const num = (v: { toString(): string } | null) => (v === null ? null : Number(v.toString()));

/** Identifies exactly what a reviewer was looking at. */
const digest = (values: { parameter_id: string; value_numeric: { toString(): string } | null; value_text: string | null }[]) =>
  sha256(values.map((v) => `${v.parameter_id}=${v.value_numeric?.toString() ?? v.value_text}`).sort().join('\n')).slice(0, 32);

@Injectable()
export class LabService {
  constructor(@Inject(Db) private readonly db: Db) {}

  private run<T>(ctx: TenantContext, work: (tx: Tx, branchId: string) => Promise<T>) {
    const branchId = ctx.branchId;
    if (!branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
    return this.db.run({ ...ctx, branchIds: branchId }, (tx) => work(tx, branchId));
  }

  private mayLook(ctx: TenantContext) {
    if (!(ctx.isOwner || ['sample.process', 'result.enter', 'result.approve'].some((p) => ctx.permissions.has(p)))) throw forbidden();
  }

  async worklist(ctx: TenantContext, q: string) {
    this.mayLook(ctx);
    const term = latinDigits(q).toUpperCase();
    return this.run(ctx, async (tx, branchId) => {
      const orders = await tx.lab_orders.findMany({
        where: {
          branch_id: branchId,
          status: { not: 'cancelled' },
          ...(term
            ? { OR: [{ order_number: term }, { samples: { some: { barcode: term } } }] }
            : { OR: [{ lab_order_items: { some: { status: { in: ['ordered', 'in_progress'] } } } }, { report_versions: { none: { status: 'published' } } }] }),
        },
        include: {
          patients: true,
          samples: { orderBy: { barcode: 'asc' } },
          lab_order_items: { include: { lab_results: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { test_code: 'asc' } },
        },
        orderBy: { created_at: 'asc' },
        take: 100,
      });
      return orders.map((o) => ({
        id: o.id,
        number: o.order_number,
        createdAt: o.created_at,
        patient: { number: o.patients.patient_number, name: o.patients.name_bn ?? o.patients.name_en },
        samples: o.samples.map((s) => ({ id: s.id, barcode: s.barcode, specimen: s.specimen, status: s.status, reason: s.rejection_reason })),
        items: o.lab_order_items.map((i) => ({ id: i.id, code: i.test_code, name: i.test_name, status: i.status, result: i.lab_results[0]?.status ?? null })),
      }));
    });
  }

  /** The order item with everything a result needs, reached through its order so branch rules apply. */
  private async load(tx: Tx, branchId: string, itemId: string) {
    const item = await tx.lab_order_items.findFirst({
      where: { id: itemId, lab_orders: { branch_id: branchId } },
      include: {
        lab_orders: { include: { patients: true } },
        lab_results: { orderBy: { version: 'desc' }, take: 1, include: { lab_result_values: true, critical_acknowledgements: true } },
        sample_order_items: { include: { samples: true } },
      },
    });
    if (!item) throw missing();
    const live = item.sample_order_items.map((s) => s.samples).filter((s) => s.status !== 'rejected');
    return { item, result: item.lab_results[0], received: live.length > 0 && live.every((s) => s.status === 'received') };
  }

  /** Locks the item so entry, review and a void of the bill cannot interleave. */
  private async lock(tx: Tx, branchId: string, itemId: string) {
    await tx.$queryRaw`SELECT 1 FROM lab_order_items WHERE id = ${itemId}::uuid FOR UPDATE`;
    const loaded = await this.load(tx, branchId, itemId);
    if (loaded.item.status === 'cancelled') throw badState('This test was cancelled');
    return loaded;
  }

  private async parameters(tx: Tx, testId: string, patient: { sex: string | null; date_of_birth: Date | null }) {
    const rows = await tx.test_parameters.findMany({
      where: { test_id: testId },
      include: { reference_ranges: true },
      orderBy: [{ sort_order: 'asc' }, { code: 'asc' }],
    });
    const today = todayInDhaka();
    const ageDays = patient.date_of_birth ? Math.floor((Date.parse(today) - patient.date_of_birth.getTime()) / 86_400_000) : null;
    return rows.map((p) => ({
      ...p,
      range: pickRange(
        p.reference_ranges.map((r) => ({
          sex: r.sex, ageMinDays: r.age_min_days, ageMaxDays: r.age_max_days, low: num(r.low), high: num(r.high),
          criticalLow: num(r.critical_low), criticalHigh: num(r.critical_high), textRange: r.text_range,
          effectiveFrom: r.effective_from.toISOString().slice(0, 10),
        })),
        patient.sex ?? 'unknown',
        ageDays,
        today,
      ),
    }));
  }

  async item(ctx: TenantContext, id: string) {
    this.mayLook(ctx);
    return this.run(ctx, async (tx, branchId) => {
      const { item, result, received } = await this.load(tx, branchId, id);
      const p = item.lab_orders.patients;
      const parameters = await this.parameters(tx, item.test_id, p);
      const stored = new Map(result?.lab_result_values.map((v) => [v.parameter_id, v]));
      return {
        id: item.id,
        orderNumber: item.lab_orders.order_number,
        test: { code: item.test_code, name: item.test_name },
        status: item.status,
        samplesReceived: received,
        patient: {
          number: p.patient_number, name: p.name_bn ?? p.name_en, sex: p.sex,
          dateOfBirth: p.date_of_birth?.toISOString().slice(0, 10) ?? null, dobIsEstimated: p.dob_is_estimated,
        },
        result: result?.status ?? null,
        seen: digest(result?.lab_result_values ?? []),
        parameters: parameters.map((x) => {
          const v = stored.get(x.id);
          return {
            id: x.id, name: v?.parameter_name ?? x.name, type: x.value_type, unit: v ? v.unit : x.unit, choices: x.choices,
            range: v ? v.ref_range : rangeText(x.range), value: v ? (v.value_numeric?.toString() ?? v.value_text) : null, flag: v?.flag ?? 'none',
          };
        }),
        acknowledgements: (result?.critical_acknowledgements ?? []).map((a) => ({ person: a.notified_person, outcome: a.outcome, at: a.notified_at })),
      };
    });
  }

  moveSample(ctx: TenantContext, id: string, change: SampleChange) {
    if (change.status === 'rejected' && !change.reason) throw new AppError(400, 'VALIDATION', 'Give the reason', ['reason']);
    return this.run(ctx, async (tx, branchId) => {
      await tx.$queryRaw`SELECT 1 FROM samples WHERE id = ${id}::uuid FOR UPDATE`;
      const sample = await tx.samples.findFirst({ where: { id, branch_id: branchId }, include: { lab_orders: true, sample_order_items: true } });
      if (!sample) throw missing();
      if (sample.lab_orders.status === 'cancelled') throw badState('The order was cancelled');
      const allowed = { collected: ['pending'], received: ['collected'], rejected: ['collected', 'received'] };
      if (!allowed[change.status].includes(sample.status)) throw badState(`The sample is ${sample.status}`);

      const itemIds = sample.sample_order_items.map((i) => i.order_item_id);
      for (const itemId of [...itemIds].sort()) await tx.$queryRaw`SELECT 1 FROM lab_order_items WHERE id = ${itemId}::uuid FOR UPDATE`;
      if (change.status === 'rejected') {
        const reviewed = await tx.lab_results.count({ where: { order_item_id: { in: itemIds }, status: { not: 'draft' } } });
        if (reviewed) throw badState('A result from this sample is already under review; send it back first');
        // Numbers typed from a rejected tube must not survive into the new one.
        await tx.lab_result_values.deleteMany({ where: { lab_results: { order_item_id: { in: itemIds }, status: 'draft' } } });
      }

      await tx.samples.update({ where: { id }, data: { status: change.status, rejection_reason: change.status === 'rejected' ? change.reason : null } });
      await tx.sample_events.create({ data: { tenant_id: ctx.tenantId, sample_id: id, event: change.status, actor_id: ctx.userId, note: change.reason } });
      if (change.status === 'received') {
        await tx.lab_order_items.updateMany({ where: { id: { in: itemIds }, status: 'ordered' }, data: { status: 'in_progress' } });
      }

      let replacement: string | null = null;
      if (change.status === 'rejected') {
        const [row] = await tx.$queryRaw<{ value: bigint }[]>`SELECT next_number('sample') AS value`;
        replacement = `S-${String(row!.value).padStart(6, '0')}`;
        const next = await tx.samples.create({
          data: { tenant_id: ctx.tenantId, branch_id: branchId, order_id: sample.order_id, barcode: replacement, specimen: sample.specimen, replaces_id: id },
        });
        await tx.sample_order_items.createMany({ data: itemIds.map((order_item_id) => ({ tenant_id: ctx.tenantId, sample_id: next.id, order_item_id })) });
      }
      await audit(tx, ctx, `sample.${change.status}`, 'sample', id);
      return { id, status: change.status, replacement };
    });
  }

  enter(ctx: TenantContext, itemId: string, values: Values) {
    return this.run(ctx, async (tx, branchId) => {
      const { item, result, received } = await this.lock(tx, branchId, itemId);
      if (!received) throw new AppError(409, 'SAMPLE_NOT_RECEIVED', 'Receive the sample first');
      if (result && result.status !== 'draft') throw badState('The result is already submitted');

      const parameters = new Map((await this.parameters(tx, item.test_id, item.lab_orders.patients)).map((p) => [p.id, p]));
      if (new Set(values.map((v) => v.parameterId)).size !== values.length) throw new AppError(400, 'VALIDATION', 'Repeated parameter', ['values']);
      const rows = values.map(({ parameterId, value }) => {
        const p = parameters.get(parameterId);
        if (!p) throw new AppError(400, 'VALIDATION', 'Unknown parameter', ['values']);
        const common = { tenant_id: ctx.tenantId, parameter_id: p.id, parameter_name: p.name, unit: p.unit, ref_range: rangeText(p.range) };
        if (p.value_type === 'numeric') {
          const text = latinDigits(value);
          if (!/^-?\d{1,12}(\.\d{1,6})?$/.test(text)) throw new AppError(400, 'VALIDATION', `${p.name} needs a number`, [p.id]);
          return { ...common, value_numeric: text, flag: flagFor(Number(text), p.range) };
        }
        if (p.value_type === 'choice' && !p.choices.includes(value)) throw new AppError(400, 'VALIDATION', `Choose a listed value for ${p.name}`, [p.id]);
        return { ...common, value_text: value, flag: 'none' as const };
      });

      const draft = result ?? (await tx.lab_results.create({ data: { tenant_id: ctx.tenantId, order_item_id: itemId, entered_by: ctx.userId } }));
      if (result) {
        await tx.lab_result_values.deleteMany({ where: { result_id: draft.id } });
        await tx.lab_results.update({ where: { id: draft.id }, data: { entered_by: ctx.userId, verified_by: null } });
      }
      await tx.lab_result_values.createMany({ data: rows.map((r) => ({ ...r, result_id: draft.id })) });
      await audit(tx, ctx, 'result.enter', 'lab_result', draft.id);
      return { critical: rows.some((r) => r.flag === 'critical') };
    });
  }

  async move(ctx: TenantContext, itemId: string, move: Move) {
    // Deliberately not `isOwner`: verifying and approving are clinical acts that need the role itself.
    const needed = move.to === 'submitted' ? 'result.enter' : 'result.approve';
    if (!ctx.permissions.has(needed)) throw forbidden();
    if (move.to === 'draft' && !move.reason) throw new AppError(400, 'VALIDATION', 'Give the reason', ['reason']);

    return this.run(ctx, async (tx, branchId) => {
      const { result, received } = await this.lock(tx, branchId, itemId);
      const from = { submitted: ['draft'], verified: ['submitted'], approved: ['verified'], draft: ['submitted', 'verified'] };
      if (!result || !from[move.to].includes(result.status)) throw badState('Not possible from the current state');
      if (result.lab_result_values.length === 0) throw badState('There are no values');
      if (move.to !== 'draft' && !received) throw new AppError(409, 'SAMPLE_NOT_RECEIVED', 'Receive the sample first');
      if (digest(result.lab_result_values) !== move.seen) throw new AppError(409, 'RESULT_CHANGED', 'The values changed; review them again');

      await tx.lab_results.update({
        where: { id: result.id },
        data: {
          status: move.to,
          ...(move.to === 'verified' ? { verified_by: ctx.userId } : {}),
          ...(move.to === 'approved' ? { approved_by: ctx.userId, approved_at: new Date() } : {}),
          ...(move.to === 'draft' ? { verified_by: null } : {}),
        },
      });
      if (move.to === 'approved') await tx.lab_order_items.update({ where: { id: itemId }, data: { status: 'completed' } });
      await audit(tx, ctx, `result.${move.to}`, 'lab_result', result.id);
      return { status: move.to };
    });
  }

  async acknowledge(ctx: TenantContext, itemId: string, ack: Ack) {
    if (!(ctx.permissions.has('result.enter') || ctx.permissions.has('result.approve'))) throw forbidden();
    return this.run(ctx, async (tx, branchId) => {
      const { result } = await this.load(tx, branchId, itemId);
      if (!result?.lab_result_values.some((v) => v.flag === 'critical')) throw badState('There is no critical value');
      const row = await tx.critical_acknowledgements.create({
        data: { tenant_id: ctx.tenantId, result_id: result.id, notified_person: ack.notifiedPerson, outcome: ack.outcome, notified_by: ctx.userId },
      });
      await audit(tx, ctx, 'result.critical_ack', 'lab_result', result.id);
      return { id: row.id };
    });
  }
}
