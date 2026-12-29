import { z } from "zod";

export const UuidParamSchema = z.object({
  id: z.string().uuid()
});

export const BatchEnqueueBodySchema = z
  .object({
    imageIds: z.array(z.string().uuid()).min(1).max(200).optional()
  })
  .strict();

export const ListImagesQuerySchema = z
  .object({
    status: z.enum(["pending", "tagged", "flagged", "failed"]).optional(),
    category: z.string().trim().min(1).max(40).optional(),
    subject: z.string().trim().min(1).max(80).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0)
  })
  .strict();

export const CreatePostBodySchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be lowercase hyphen-separated"),
    title: z.string().trim().min(3).max(200),
    body: z.string().trim().min(10).max(50000),
    category: z.string().trim().min(2).max(40)
  })
  .strict();

export const ListPostsQuerySchema = z
  .object({
    slug: z.string().trim().min(1).max(120).optional()
  })
  .strict();

export const ForcedCheckBodySchema = z
  .object({
    imageId: z.string().uuid()
  })
  .strict();

export const ListSuggestionsQuerySchema = z
  .object({
    postId: z.string().uuid().optional(),
    decision: z.enum(["accepted", "rejected"]).optional(),
    reviewed: z
      .enum(["true", "false"])
      .transform((v) => v === "true")
      .optional()
  })
  .strict();

export const ReviewBodySchema = z
  .object({
    action: z.enum(["approve", "reject"]),
    reviewer: z.string().trim().min(1).max(100),
    note: z.string().trim().max(500).optional()
  })
  .strict();

export const CostsQuerySchema = z
  .object({
    batchRunId: z.string().uuid().optional()
  })
  .strict();
