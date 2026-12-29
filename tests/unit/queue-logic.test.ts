import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { computeRetryDelayMs, type JobItem, type JobsRepository } from "../../src/jobs/queue.js";
import { runWorkerOnce } from "../../src/jobs/worker-loop.js";
import { createLogger } from "../../src/logger.js";

function captureLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString("utf8").trim());
      cb();
    }
  });
  return { logger: createLogger("debug", stream), lines };
}

describe("queue retry backoff and worker dead-letter alert", () => {
  it("caps exponential retry backoff at 30 seconds", () => {
    expect(computeRetryDelayMs(1, 2000)).toBe(2000);
    expect(computeRetryDelayMs(2, 2000)).toBe(8000);
    expect(computeRetryDelayMs(3, 2000)).toBe(30000);
    expect(computeRetryDelayMs(5, 2000)).toBe(30000);
  });

  it("emits structured BATCH_FAILURE alert when retries are exhausted", async () => {
    const { logger, lines } = captureLogger();
    const item: JobItem = {
      id: "item-1",
      batchRunId: "batch-1",
      tenantId: "default",
      stage: "tag_image",
      imageId: "img-1",
      postId: null,
      dependsOnItemId: null,
      status: "running",
      attempts: 3,
      maxAttempts: 3,
      runAfter: new Date(),
      lockedBy: "w1",
      lockedAt: new Date(),
      lastError: null
    };

    const repo: JobsRepository = {
      enqueueImageIngestBatch: async () => {
        throw new Error("unused");
      },
      enqueuePostEmbedJob: async () => {
        throw new Error("unused");
      },
      getBatchDetail: async () => null,
      getLatestPostEmbedItem: async () => null,
      claimNextItem: async () => item,
      markSucceeded: async () => {},
      markFlaggedAndSkipDependents: async () => {},
      markDeadAndSkipDependents: async (_id, code) => ({ ...item, status: "dead", lastError: code }),
      scheduleRetry: async () => {
        throw new Error("should not retry when attempts exhausted");
      },
      reclaimStaleLeases: async () => 0,
      recomputeBatchStatus: async () => "completed_with_failures"
    };

    const handled = await runWorkerOnce({
      workerId: "w1",
      jobsRepo: repo,
      handlers: {
        tag_image: async () => ({ status: "failed", code: "INVALID_MODEL_OUTPUT", retryable: true }),
        embed_image: async () => ({ status: "succeeded" }),
        embed_post: async () => ({ status: "succeeded" })
      },
      logger,
      retryBaseMs: 2000,
      leaseSeconds: 120
    });

    expect(handled).toBe(true);
    expect(lines).toHaveLength(1);
    const log = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(log.event).toBe("batch_item_dead");
    expect(log.alert).toBe("BATCH_FAILURE");
    expect(log.lastError).toBe("INVALID_MODEL_OUTPUT");
  });
});
