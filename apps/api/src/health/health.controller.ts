import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Redis } from 'ioredis';
import pg from 'pg';
import { Public } from '../access/context.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(pg.Pool) private readonly db: pg.Pool,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  @Public()
  @Get()
  async check() {
    const [database, redis] = await Promise.all([
      this.db.query('SELECT 1').then(() => 'up', () => 'down'),
      this.redis.ping().then(() => 'up', () => 'down'),
    ]);
    const body = { database, redis };
    if (database !== 'up' || redis !== 'up') throw new ServiceUnavailableException(body);
    return body;
  }
}
