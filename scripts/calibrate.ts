import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig } from "../src/config.js";
import { PgEmbeddingsRepository } from "../src/data/embeddings-repo.js";
import { createPool } from "../src/data/pool.js";
import { PgPostsRepository } from "../src/data/posts-repo.js";
import {
  selectCalibrationPoint,
  summarizeEval,
  type CalibrationPoint,
  type EvalPost,
  type EvalPostResult
} from "../src/domain/eval.js";
import { evaluateCandidate } from "../src/domain/guard.js";
import { derivePostIntent } from "../src/domain/post-intent.js";
import { loadTaxonomy } from "../src/domain/taxonomy.js";

async function runCalibration() {
  const config = loadConfig({ ...process.env, AI_PROVIDER: process.env.AI_PROVIDER ?? "fake" });
  const pool = createPool(config.DATABASE_URL);
  const taxonomy = loadTaxonomy();
  const postsRepo = new PgPostsRepository(pool);
  const embeddingsRepo = new PgEmbeddingsRepository(pool);
  const evalPosts = JSON.parse(
    readFileSync(resolve(process.cwd(), "eval/posts.json"), "utf8")
  ) as EvalPost[];

  const embeddingModel =
    config.AI_PROVIDER === "gemini" ? config.EMBEDDING_MODEL : "fake-embed";

  try {
    const loaded = [];
    for (const ep of evalPosts) {
      const post = await postsRepo.getBySlug("default", ep.slug);
      if (!post) throw new Error(`Missing seeded post ${ep.slug}`);
      const emb = await embeddingsRepo.getPostEmbedding("default", post.id, embeddingModel);
      if (!emb) throw new Error(`Missing embedding for post ${ep.slug}`);
      const candidates = await embeddingsRepo.findNearestTaggedImages({
        tenantId: "default",
        model: embeddingModel,
        dimensions: config.EMBEDDING_DIMENSIONS,
        queryVector: emb.vector,
        limit: config.MATCH_TOP_K
      });
      loaded.push({ ep, intent: derivePostIntent(post, taxonomy), candidates });
    }

    const points: CalibrationPoint[] = [];
    for (let sim = 0.35; sim <= 0.751; sim += 0.05) {
      for (let conf = 0.5; conf <= 0.901; conf += 0.05) {
        const minSimilarity = Math.round(sim * 100) / 100;
        const minImageConfidence = Math.round(conf * 100) / 100;
        const results: EvalPostResult[] = loaded.map(({ ep, intent, candidates }) => {
          const accepted = candidates.find(
            (c) =>
              evaluateCandidate({
                postIntent: intent,
                image: {
                  status: c.status,
                  category: c.category,
                  canonicalSubject: c.canonicalSubject,
                  subject: c.subject,
                  confidence: c.confidence
                },
                similarity: c.similarity,
                minSimilarity,
                minImageConfidence,
                taxonomy
              }).decision === "accepted"
          );
          return {
            slug: ep.slug,
            expectedImageFile: ep.expectedImageFile,
            expectedSubjectSlug: ep.expectedSubjectSlug,
            outcome: accepted ? "matched" : "no_confident_match",
            topImageFile: accepted?.fileName ?? null,
            topSubjectSlug: accepted?.canonicalSubject ?? null,
            reasons: accepted ? [] : ["guard_rejected"]
          };
        });
        const summary = summarizeEval(results);
        points.push({
          minSimilarity,
          minImageConfidence,
          top1Precision: summary.top1Precision,
          noMatchAccuracy: summary.noMatchAccuracy
        });
      }
    }

    const best = selectCalibrationPoint(points);
    console.log("Recommended calibration point:", JSON.stringify(best));
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCalibration().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
