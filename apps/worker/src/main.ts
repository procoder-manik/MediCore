import { startSystemWorker } from './system.js';

const url = process.env.REDIS_URL;
if (!url) throw new Error('Invalid environment: REDIS_URL');

const worker = startSystemWorker({ url });
worker.on('error', (err) => console.error(JSON.stringify({ level: 'error', message: err.message })));
await worker.waitUntilReady();
console.log(JSON.stringify({ level: 'info', message: 'worker ready' }));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void worker.close().then(() => process.exit(0)));
}
