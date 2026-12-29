import { z } from "zod";

const ConfigSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z
      .string()
      .min(1)
      .refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://"), {
        message: "Must be a postgres:// or postgresql:// URL"
      }),
    AI_PROVIDER: z.enum(["gemini", "fake"]).default("gemini"),
    GEMINI_API_KEY: z.string().optional(),
    VISION_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
    EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-001"),
    EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(768),
    MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.55),
    MIN_IMAGE_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.7),
    MATCH_TOP_K: z.coerce.number().int().min(1).max(50).default(10),
    MAX_TAG_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
    RETRY_BASE_MS: z.coerce.number().int().min(1).default(2000),
    DAILY_BUDGET_USD: z.coerce.number().min(0).default(1.0),
    RUN_BUDGET_USD: z.coerce.number().min(0).default(0.5),
    WORKER_POLL_MS: z.coerce.number().int().min(50).default(500),
    WORKER_LEASE_SECONDS: z.coerce.number().int().min(10).default(120),
    MAX_EMBED_CHARS: z.coerce.number().int().min(1000).default(8000),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info")
  })
  .superRefine((data, ctx) => {
    if (data.AI_PROVIDER === "gemini") {
      if (!data.GEMINI_API_KEY || data.GEMINI_API_KEY.trim().length < 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["GEMINI_API_KEY"],
          message: "GEMINI_API_KEY is required (min 10 characters) when AI_PROVIDER=gemini"
        });
      }
    }
  });

export type AppConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join(".") || "env"))];
    throw new Error(`Invalid environment configuration for variable(s): ${names.join(", ")}`);
  }
  return result.data;
}
