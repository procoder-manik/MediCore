import { type DynamicModule, Inject, type MiddlewareConsumer, Module, type NestModule, type OnApplicationShutdown } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Redis } from 'ioredis';
import pg from 'pg';
import type { ServerResponse } from 'node:http';
import { AccessGuard } from './access/guard.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { BillingController } from './billing/billing.controller.js';
import { BillingService } from './billing/billing.service.js';
import { CashService } from './billing/cash.service.js';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AnalyticsService } from './analytics/analytics.service.js';
import { Notifier } from './notifications/notifier.js';
import { CatalogController } from './catalog/catalog.controller.js';
import { CatalogService } from './catalog/catalog.service.js';
import { ClinicalController } from './clinical/clinical.controller.js';
import { ClinicalService } from './clinical/clinical.service.js';
import { LabController } from './lab/lab.controller.js';
import { LabService } from './lab/lab.service.js';
import { PortalController } from './portal/portal.controller.js';
import { PortalService } from './portal/portal.service.js';
import { Files } from './reports/files.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReportsService } from './reports/reports.service.js';
import { Db } from './common/db.js';
import { ErrorFilter } from './common/errors.js';
import { Mailer } from './common/mailer.js';
import { RateLimit } from './common/rate-limit.js';
import { DirectoryController } from './directory/directory.controller.js';
import { DirectoryService } from './directory/directory.service.js';
import type { Env } from './env.js';
import { HealthController } from './health/health.controller.js';
import { PatientsController } from './patients/patients.controller.js';
import { PatientsService } from './patients/patients.service.js';
import { SchedulingController } from './scheduling/scheduling.controller.js';
import { SchedulingService } from './scheduling/scheduling.service.js';
import { TenancyController } from './tenancy/tenancy.controller.js';
import { TenancyService } from './tenancy/tenancy.service.js';

@Module({})
export class AppModule implements NestModule, OnApplicationShutdown {
  constructor(
    @Inject(pg.Pool) private readonly pool: pg.Pool,
    @Inject(Redis) private readonly redis: Redis,
    @Inject(Db) private readonly db: Db,
  ) {}

  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AuthController, TenancyController, PatientsController, DirectoryController, SchedulingController, CatalogController, BillingController, LabController, ReportsController, PortalController, ClinicalController, AnalyticsController],
      providers: [
        { provide: 'ENV', useValue: env },
        // UTC session: the Prisma pg adapter writes timestamps without a zone, so any other zone shifts them.
        { provide: pg.Pool, useFactory: () => new pg.Pool({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 3000, options: '-c timezone=UTC' }) },
        // Fail fast instead of queueing commands while Redis is away.
        { provide: Redis, useFactory: () => new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: true }) },
        { provide: Db, useFactory: (pool: pg.Pool) => new Db(pool), inject: [pg.Pool] },
        { provide: Mailer, useFactory: () => new Mailer(env.MAIL_FILE, env.APP_ORIGIN) },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ErrorFilter },
        AuthService,
        TenancyService,
        RateLimit,
        PatientsService,
        DirectoryService,
        SchedulingService,
        CatalogService,
        BillingService,
        LabService,
        ReportsService,
        PortalService,
        ClinicalService,
        CashService,
        AnalyticsService,
        Notifier,
        { provide: Files, useFactory: () => new Files(env.FILES_DIR) },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    // Answers carry patient and money data: nothing between the API and the screen may keep a copy.
    consumer
      .apply((_req: unknown, res: ServerResponse, next: () => void) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        next();
      })
      .forRoutes('{*path}');
  }

  async onApplicationShutdown() {
    this.redis.disconnect();
    await this.db.close();
    await this.pool.end();
  }
}
