import type { Logger } from "../logger.js";
import { computeRetryDelayMs, type JobItem, type JobsRepository } from "./queue.js";

export type HandlerOutcome =
  | { status: "succeeded" }
  | { status: "flagged"; reason: string }
  | { status: "failed"; code: string; retryable: boolean };

export type ItemHandler = (item: JobItem) => Promise<HandlerOutcome>;

export interface WorkerOptions {
  workerId: string;
  jobsRepo: JobsRepository;
  handlers: Record<JobItem["stage"], ItemHandler>;
  logger: Logger;
  retryBaseMs: number;
  leaseSeconds: number;
  now?: () => Date;
}

export async function runWorkerOnce(options: WorkerOptions): Promise<boolean> {
  const nowFn = options.now ?? (() => new Date());
  const item = await options.jobsRepo.claimNextItem(options.workerId, nowFn());
  if (!item) {
    return false;
  }

  const handler = options.handlers[item.stage];
  let outcome: HandlerOutcome;
  try {
    outcome = await handler(item);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    outcome = { status: "failed", code: message.slice(0, 120) || "UNEXPECTED_ERROR", retryable: true };
  }

  if (outcome.status === "succeeded") {
    await options.jobsRepo.markSucceeded(item.id);
    return true;
  }

  if (outcome.status === "flagged") {
    await options.jobsRepo.markFlaggedAndSkipDependents(item.id, outcome.reason);
    options.logger.warn("batch_item_flagged", {
      tenantId: item.tenantId,
      batchRunId: item.batchRunId,
      jobItemId: item.id,
      stage: item.stage,
      reason: outcome.reason
    });
    return true;
  }

  if (outcome.retryable && item.attempts < item.maxAttempts) {
    const delayMs = computeRetryDelayMs(item.attempts, options.retryBaseMs);
    const runAfter = new Date(nowFn().getTime() + delayMs);
    await options.jobsRepo.scheduleRetry(item.id, runAfter, outcome.code);
    options.logger.warn("batch_item_retry_scheduled", {
      tenantId: item.tenantId,
      batchRunId: item.batchRunId,
      jobItemId: item.id,
      stage: item.stage,
      attempt: item.attempts,
      delayMs,
      errorCode: outcome.code
    });
    return true;
  }

  const deadItem = await options.jobsRepo.markDeadAndSkipDependents(item.id, outcome.code);
  options.logger.error("batch_item_dead", {
    alert: "BATCH_FAILURE",
    tenantId: deadItem.tenantId,
    batchRunId: deadItem.batchRunId,
    jobItemId: deadItem.id,
    stage: deadItem.stage,
    attempts: deadItem.attempts,
    lastError: outcome.code
  });
  return true;
}

export async function drainQueue(
  options: WorkerOptions,
  maxIterations = 500,
  delayBetweenItemsMs = 0
): Promise<number> {
  await options.jobsRepo.reclaimStaleLeases(options.leaseSeconds, (options.now ?? (() => new Date()))());
  let processed = 0;
  for (let i = 0; i < maxIterations; i++) {
    const didWork = await runWorkerOnce(options);
    if (!didWork) {
      break;
    }
    processed += 1;
    if (delayBetweenItemsMs > 0) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, delayBetweenItemsMs));
    }
  }
  return processed;
}
