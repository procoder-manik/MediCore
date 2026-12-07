import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { sha256 } from './crypto.js';
import { AppError } from './errors.js';

const WINDOW_SECONDS = 15 * 60;

@Injectable()
export class RateLimit {
  constructor(@Inject(Redis) private readonly redis: Redis) {}

  async hit(key: string, max: number) {
    const name = `rl:${sha256(key)}`;
    const count = await this.redis.incr(name);
    if (count === 1) await this.redis.expire(name, WINDOW_SECONDS);
    if (count > max) throw new AppError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.');
  }

  clear(key: string) {
    return this.redis.del(`rl:${sha256(key)}`);
  }
}
