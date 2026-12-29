import { z } from "zod";
import { resolveSubject, type Taxonomy } from "./taxonomy.js";

export const TagSchema = z
  .object({
    subject: z.string().trim().min(2).max(80),
    category: z.string().trim().min(2).max(40),
    attributes: z.array(z.string().trim().min(1).max(40)).min(2).max(8),
    caption: z.string().trim().min(10).max(240),
    confidence: z.number().min(0).max(1)
  })
  .strict();

export type TagResult = z.infer<typeof TagSchema>;

export type ParsedTagOutcome =
  | {
      ok: false;
      code: "INVALID_MODEL_OUTPUT";
      issues: string[];
    }
  | {
      ok: true;
      status: "tagged" | "flagged";
      flagReason: string | null;
      canonicalSubject: string | null;
      data: TagResult;
    };

export function parseTagResponse(
  rawText: string,
  taxonomy: Taxonomy,
  minConfidence: number
): ParsedTagOutcome {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      code: "INVALID_MODEL_OUTPUT",
      issues: ["Model response is not valid JSON"]
    };
  }

  const result = TagSchema.safeParse(parsedJson);
  if (!result.success) {
    return {
      ok: false,
      code: "INVALID_MODEL_OUTPUT",
      issues: result.error.issues.map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
    };
  }

  const data = result.data;
  const resolved = resolveSubject(data.subject, taxonomy);

  if (!resolved) {
    return {
      ok: true,
      status: "flagged",
      flagReason: `UNKNOWN_SUBJECT: ${data.subject}`,
      canonicalSubject: null,
      data
    };
  }

  if (data.confidence < minConfidence) {
    return {
      ok: true,
      status: "flagged",
      flagReason: `LOW_CONFIDENCE: ${data.confidence}`,
      canonicalSubject: resolved.slug,
      data
    };
  }

  return {
    ok: true,
    status: "tagged",
    flagReason: null,
    canonicalSubject: resolved.slug,
    data
  };
}
