import { Worker, type ConnectionOptions } from 'bullmq';

/** Placeholder queue that proves the worker runs. Real jobs carry ids only, never patient data. */
export function startSystemWorker(connection: ConnectionOptions, queue = 'system'): Worker {
  return new Worker(
    queue,
    async (job) => {
      if (job.name !== 'ping') throw new Error(`unknown job ${job.name}`);
      return 'pong';
    },
    { connection },
  );
}
