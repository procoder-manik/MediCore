import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import type { PackageInput, ReferrerInput, TestInput } from './catalog.controller.js';

// ponytail: whole lists, a centre has a few hundred tests; add server search past a couple of thousand.
const MAX = 2000;

const unknown = (field: string) => new AppError(400, 'VALIDATION', `Unknown ${field}`, [field]);
const taken = () => new AppError(409, 'DUPLICATE', 'This code is already used');

@Injectable()
export class CatalogService {
  constructor(@Inject(Db) private readonly db: Db) {}

  tests(ctx: TenantContext) {
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.tests.findMany({ orderBy: { code: 'asc' }, take: MAX });
      const overrides = ctx.branchId ? await tx.branch_test_prices.findMany({ where: { branch_id: ctx.branchId } }) : [];
      const local = new Map(overrides.map((o) => [o.test_id, o.price.toFixed(2)]));
      return rows.map((t) => ({
        id: t.id, code: t.code, nameEn: t.name_en, nameBn: t.name_bn, departmentId: t.department_id, specimen: t.specimen,
        preparation: t.preparation, turnaroundHours: t.turnaround_hours, price: t.price.toFixed(2),
        branchPrice: local.get(t.id) ?? null, isActive: t.is_active,
      }));
    });
  }

  saveTest(ctx: TenantContext, id: string | null, input: TestInput) {
    return this.db.run(ctx, async (tx) => {
      if (!(await tx.departments.count({ where: { id: input.departmentId } }))) throw unknown('departmentId');
      if (await tx.tests.count({ where: { code: input.code, ...(id ? { id: { not: id } } : {}) } })) throw taken();
      const data = {
        code: input.code, name_en: input.nameEn, name_bn: input.nameBn, department_id: input.departmentId, specimen: input.specimen,
        preparation: input.preparation, turnaround_hours: input.turnaroundHours, price: input.price, is_active: input.isActive,
      };
      let before: string | undefined;
      if (id) {
        const current = await tx.tests.findFirst({ where: { id } });
        if (!current) throw new AppError(404, 'NOT_FOUND', 'Test not found');
        before = current.price.toFixed(2);
      }
      const row = id ? await tx.tests.update({ where: { id }, data }) : await tx.tests.create({ data: { tenant_id: ctx.tenantId, ...data } });
      // Old bills keep their own copy of the price; this only records who changed the list price.
      await audit(tx, ctx, id ? 'test.update' : 'test.create', 'test', row.id, { priceFrom: before ?? '', priceTo: input.price });
      return { id: row.id };
    });
  }

  setBranchPrice(ctx: TenantContext, testId: string, price: string | null) {
    const branchId = ctx.branchId;
    if (!branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
    return this.db.run(ctx, async (tx) => {
      if (!(await tx.tests.count({ where: { id: testId } }))) throw new AppError(404, 'NOT_FOUND', 'Test not found');
      if (price === null) await tx.branch_test_prices.deleteMany({ where: { branch_id: branchId, test_id: testId } });
      else {
        await tx.branch_test_prices.upsert({
          where: { branch_id_test_id: { branch_id: branchId, test_id: testId } },
          create: { tenant_id: ctx.tenantId, branch_id: branchId, test_id: testId, price },
          update: { price },
        });
      }
      await audit(tx, ctx, 'test.branch_price', 'test', testId, { price: price ?? 'default' });
      return { id: testId };
    });
  }

  packages(ctx: TenantContext) {
    return this.db.run(ctx, async (tx) =>
      (await tx.test_packages.findMany({ orderBy: { code: 'asc' }, take: MAX, include: { test_package_items: { select: { test_id: true } } } })).map((p) => ({
        id: p.id, code: p.code, nameEn: p.name_en, nameBn: p.name_bn, price: p.price.toFixed(2), isActive: p.is_active,
        testIds: p.test_package_items.map((i) => i.test_id),
      })),
    );
  }

  private async setPackageTests(tx: Tx, ctx: TenantContext, packageId: string, testIds: string[]) {
    if ((await tx.tests.count({ where: { id: { in: testIds } } })) !== testIds.length) throw unknown('testIds');
    await tx.test_package_items.deleteMany({ where: { package_id: packageId } });
    await tx.test_package_items.createMany({ data: testIds.map((test_id) => ({ tenant_id: ctx.tenantId, package_id: packageId, test_id })) });
  }

  savePackage(ctx: TenantContext, id: string | null, input: PackageInput) {
    return this.db.run(ctx, async (tx) => {
      if (await tx.test_packages.count({ where: { code: input.code, ...(id ? { id: { not: id } } : {}) } })) throw taken();
      if (id && !(await tx.test_packages.count({ where: { id } }))) throw new AppError(404, 'NOT_FOUND', 'Package not found');
      const data = { code: input.code, name_en: input.nameEn, name_bn: input.nameBn, price: input.price, is_active: input.isActive };
      const row = id ? await tx.test_packages.update({ where: { id }, data }) : await tx.test_packages.create({ data: { tenant_id: ctx.tenantId, ...data } });
      await this.setPackageTests(tx, ctx, row.id, input.testIds);
      await audit(tx, ctx, id ? 'package.update' : 'package.create', 'test_package', row.id, { priceTo: input.price });
      return { id: row.id };
    });
  }

  referrers(ctx: TenantContext) {
    return this.db.run(ctx, async (tx) =>
      (await tx.referrers.findMany({ where: { is_active: true }, orderBy: { name: 'asc' }, take: MAX })).map((r) => ({ id: r.id, kind: r.kind, name: r.name, phone: r.phone })),
    );
  }

  addReferrer(ctx: TenantContext, input: ReferrerInput) {
    return this.db.run(ctx, async (tx) => {
      const row = await tx.referrers.create({ data: { tenant_id: ctx.tenantId, ...input } });
      await audit(tx, ctx, 'referrer.create', 'referrer', row.id);
      return { id: row.id };
    });
  }
}
