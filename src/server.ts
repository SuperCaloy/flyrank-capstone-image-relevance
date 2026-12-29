import { loadConfig } from "./config.js";
import { buildExpressApp, createAppContext } from "./container.js";

const config = loadConfig();
const ctx = createAppContext(config);
const app = buildExpressApp(ctx);

const server = app.listen(config.PORT, () => {
  ctx.logger.info("server_started", {
    port: config.PORT,
    aiProvider: config.AI_PROVIDER,
    visionModel: ctx.provider.visionModel,
    embeddingModel: ctx.provider.embeddingModel
  });
});

async function shutdown(signal: string): Promise<void> {
  ctx.logger.info("server_stopping", { signal });
  server.close(async () => {
    await ctx.pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
