import { hostname } from "node:os";
import { loadConfig } from "./config.js";
import { createAppContext } from "./container.js";
import { runWorkerOnce } from "./jobs/worker-loop.js";

const config = loadConfig();
const ctx = createAppContext(config);
const workerId = `${hostname()}-${process.pid}`;
let stopping = false;

async function loop(): Promise<void> {
  ctx.logger.info("worker_started", {
    workerId,
    pollMs: config.WORKER_POLL_MS,
    aiProvider: config.AI_PROVIDER
  });

  while (!stopping) {
    try {
      await ctx.jobsRepo.reclaimStaleLeases(config.WORKER_LEASE_SECONDS);
      const didWork = await runWorkerOnce({
        workerId,
        jobsRepo: ctx.jobsRepo,
        handlers: ctx.handlers,
        logger: ctx.logger,
        retryBaseMs: config.RETRY_BASE_MS,
        leaseSeconds: config.WORKER_LEASE_SECONDS
      });
      if (!didWork) {
        await new Promise((resolve) => setTimeout(resolve, config.WORKER_POLL_MS));
      }
    } catch (err) {
      ctx.logger.error("worker_loop_error", {
        workerId,
        error: err instanceof Error ? err.message : String(err)
      });
      await new Promise((resolve) => setTimeout(resolve, config.WORKER_POLL_MS));
    }
  }

  await ctx.pool.end();
  ctx.logger.info("worker_stopped", { workerId });
}

process.on("SIGINT", () => {
  stopping = true;
});
process.on("SIGTERM", () => {
  stopping = true;
});

void loop();
