import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import { AppModule } from './app.module.js';
import { assertRestrictedRole } from './database.js';
import { readEnv } from './env.js';

const env = readEnv();
const app = await NestFactory.create(AppModule.register(env), { logger: new ConsoleLogger({ json: true }) });
app.setGlobalPrefix('api/v1');
app.enableShutdownHooks();
await assertRestrictedRole(app.get(pg.Pool));
await app.listen(env.API_PORT, '127.0.0.1');
