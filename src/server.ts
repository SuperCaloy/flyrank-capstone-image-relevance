import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { createPool, checkDbHealth } from "./data/pool.js";

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const pool = createPool(config.DATABASE_URL);

const app = createApp({
  config,
  logger,
  checkDb: () => checkDbHealth(pool)
});

const server = app.listen(config.PORT, () => {
  logger.info("server_started", { port: config.PORT, aiProvider: config.AI_PROVIDER });
});

async function shutdown(signal: string): Promise<void> {
  logger.info("server_stopping", { signal });
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
