import crypto from 'crypto';
import type { BackgroundJob } from '../../src/types.ts';
import { store } from '../store.ts';
import { eventBus } from './eventBus.ts';

export type JobContext = {
  updateProgress: (progress: number, stage: string) => void;
};

export function enqueueBackgroundJob<T extends Record<string, unknown>>(params: {
  userId: string;
  type: BackgroundJob['type'];
  initialStage: string;
  worker: (ctx: JobContext) => Promise<T>;
}): BackgroundJob {
  const now = new Date().toISOString();
  const job: BackgroundJob = {
    taskId: crypto.randomUUID(),
    userId: params.userId,
    type: params.type,
    status: 'queued',
    progress: 5,
    stage: params.initialStage,
    createdAt: now,
    updatedAt: now,
  };

  store.saveJob(job);
  eventBus.publish({ type: 'job:update', userId: params.userId, job });

  const updateJob = (patch: Partial<BackgroundJob>) => {
    const current = store.findJobById(job.taskId) || job;
    const updated: BackgroundJob = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    store.saveJob(updated);
    eventBus.publish({ type: 'job:update', userId: params.userId, job: updated });
  };

  // Run asynchronously off the request tick
  setImmediate(async () => {
    updateJob({ status: 'processing', progress: 15 });
    try {
      const result = await params.worker({
        updateProgress: (progress: number, stage: string) => {
          updateJob({
            status: 'processing',
            progress: Math.max(0, Math.min(99, Math.round(progress))),
            stage,
          });
        },
      });
      updateJob({
        status: 'completed',
        progress: 100,
        stage: 'Completed',
        result,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Background job failed.';
      updateJob({
        status: 'failed',
        progress: 100,
        stage: 'Failed',
        error: msg,
      });
    }
  });

  return job;
}
