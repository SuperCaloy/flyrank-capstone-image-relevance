import express from "express";
import { resolve } from "node:path";
import type { AppConfig } from "./config.js";
import type { Logger } from "./logger.js";
import { createErrorHandler } from "./http/error-handler.js";
import { createHealthRouter } from "./http/routes/health.js";
import { tenantMiddleware } from "./http/tenant.js";

export interface AppDeps {
  config: AppConfig;
  logger: Logger;
  checkDb: () => Promise<boolean>;
  routers?: Array<{ path: string; router: express.Router }>;
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));
  app.use(tenantMiddleware);

  app.use("/health", createHealthRouter(deps.checkDb));

  for (const mount of deps.routers ?? []) {
    app.use(mount.path, mount.router);
  }

  app.use("/corpus/images", express.static(resolve(process.cwd(), "corpus/images"), { index: false }));
  app.use(express.static(resolve(process.cwd(), "public")));

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found"
      }
    });
  });

  app.use(createErrorHandler(deps.logger));
  return app;
}
