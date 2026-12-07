import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Queue, QueueEvents } from 'bullmq';
import { startSystemWorker } from '../dist/system.js';

test('worker processes a ping job', async () => {
  const connection = { url: process.env.REDIS_URL };
  const name = `system-test-${process.pid}`;
  const events = new QueueEvents(name, { connection });
  await events.waitUntilReady();
  const worker = startSystemWorker(connection, name);
  const queue = new Queue(name, { connection });
  try {
    const job = await queue.add('ping', {});
    assert.equal(await job.waitUntilFinished(events, 10_000), 'pong');
  } finally {
    await worker.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  }
});
