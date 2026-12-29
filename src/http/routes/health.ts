import { Router } from "express";

export function createHealthRouter(checkDb: () => Promise<boolean>): Router {
  const router = Router();
  router.get("/", async (_req, res) => {
    const dbUp = await checkDb();
    if (!dbUp) {
      res.status(503).json({
        error: {
          code: "DB_UNAVAILABLE",
          message: "Database connectivity check failed"
        }
      });
      return;
    }
    res.status(200).json({ status: "ok", db: "up" });
  });
  return router;
}
