import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Writable } from "node:stream";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { FakeAiProvider } from "../../src/ai/fake-provider.js";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { loadPricing } from "../../src/domain/cost.js";
import { summarizeEval, type EvalPost, type EvalPostResult } from "../../src/domain/eval.js";
import { loadTaxonomy } from "../../src/domain/taxonomy.js";
import { createBatchesRouter } from "../../src/http/routes/batches.js";
import { createCostsRouter } from "../../src/http/routes/costs.js";
import { createImagesRouter } from "../../src/http/routes/images.js";
import { createPostsRouter } from "../../src/http/routes/posts.js";
import { createSuggestionsRouter } from "../../src/http/routes/suggestions.js";
import { createJobHandlers } from "../../src/jobs/handlers.js";
import { drainQueue } from "../../src/jobs/worker-loop.js";
import { createLogger } from "../../src/logger.js";
import { createBatchService } from "../../src/services/batch-service.js";
import { createEmbeddingService } from "../../src/services/embedding-service.js";
import { createMatchingService } from "../../src/services/matching-service.js";
import { createPostService } from "../../src/services/post-service.js";
import { createReviewService } from "../../src/services/review-service.js";
import { createTaggingService } from "../../src/services/tagging-service.js";
import type { CorpusManifest } from "../../scripts/download-corpus.js";
import { createInMemoryRepos } from "../helpers/in-memory-store.js";

describe("end-to-end API flow (all 6 probes + tenant isolation + review replay)", () => {
  it("runs the full 50-image corpus and 12-post eval set through HTTP endpoints", async () => {
    const config = loadConfig({
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/image_relevance",
      AI_PROVIDER: "fake"
    });
    const logger = createLogger("error", new Writable({ write(_c, _e, cb) { cb(); } }));
    const repos = createInMemoryRepos();
    const provider = new FakeAiProvider();
    const taxonomy = loadTaxonomy();
    const pricing = loadPricing();

    const batchService = createBatchService({
      tenantsRepo: repos.tenantsRepo,
      imagesRepo: repos.imagesRepo,
      jobsRepo: repos.jobsRepo,
      maxTagAttempts: config.MAX_TAG_ATTEMPTS
    });
    const taggingService = createTaggingService({
      imagesRepo: repos.imagesRepo,
      costsRepo: repos.costsRepo,
      provider,
      taxonomy,
      pricing,
      minImageConfidence: config.MIN_IMAGE_CONFIDENCE,
      dailyBudgetUsd: config.DAILY_BUDGET_USD,
      runBudgetUsd: config.RUN_BUDGET_USD
    });
    const embeddingService = createEmbeddingService({
      imagesRepo: repos.imagesRepo,
      postsRepo: repos.postsRepo,
      embeddingsRepo: repos.embeddingsRepo,
      costsRepo: repos.costsRepo,
      provider,
      pricing,
      embeddingDimensions: config.EMBEDDING_DIMENSIONS,
      maxEmbedChars: config.MAX_EMBED_CHARS,
      dailyBudgetUsd: config.DAILY_BUDGET_USD,
      runBudgetUsd: config.RUN_BUDGET_USD
    });
    const postService = createPostService({
      tenantsRepo: repos.tenantsRepo,
      postsRepo: repos.postsRepo,
      embeddingsRepo: repos.embeddingsRepo,
      jobsRepo: repos.jobsRepo,
      taxonomy,
      embeddingModel: provider.embeddingModel,
      maxAttempts: config.MAX_TAG_ATTEMPTS
    });
    const matchingService = createMatchingService({
      postsRepo: repos.postsRepo,
      imagesRepo: repos.imagesRepo,
      embeddingsRepo: repos.embeddingsRepo,
      suggestionsRepo: repos.suggestionsRepo,
      taxonomy,
      embeddingModel: provider.embeddingModel,
      embeddingDimensions: config.EMBEDDING_DIMENSIONS,
      minSimilarity: config.MIN_SIMILARITY,
      minImageConfidence: config.MIN_IMAGE_CONFIDENCE,
      matchTopK: config.MATCH_TOP_K
    });
    const reviewService = createReviewService({
      suggestionsRepo: repos.suggestionsRepo,
      reviewsRepo: repos.reviewsRepo
    });
    const handlers = createJobHandlers({
      processTagImageItem: taggingService.processTagImageItem,
      processEmbedImageItem: embeddingService.processEmbedImageItem,
      processEmbedPostItem: embeddingService.processEmbedPostItem
    });

    const app = createApp({
      config,
      logger,
      checkDb: async () => true,
      routers: [
        { path: "/api/images/batch", router: createBatchesRouter(batchService) },
        { path: "/api/images", router: createImagesRouter({ imagesRepo: repos.imagesRepo, costsRepo: repos.costsRepo }) },
        { path: "/api/posts", router: createPostsRouter({ postService, matchingService }) },
        { path: "/api/suggestions", router: createSuggestionsRouter(reviewService) },
        { path: "/api/costs", router: createCostsRouter({ costsRepo: repos.costsRepo, dailyBudgetUsd: config.DAILY_BUDGET_USD }) }
      ]
    });

    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), "corpus/manifest.json"), "utf8")) as CorpusManifest;
    for (const entry of manifest.entries) {
      await repos.imagesRepo.insertIfAbsent({
        tenantId: "default",
        fileName: entry.fileName,
        relativePath: `corpus/images/${entry.fileName}`,
        sha256: entry.sha256,
        source: entry.source,
        sourceUrl: entry.sourceUrl,
        photographer: entry.photographer,
        license: entry.license,
        licenseUrl: entry.licenseUrl
      });
    }

    // PROBE 1: enqueue batch (202), duplicate returns 200, drain queue, verify >=1 flagged.
    const enqueue1 = await request(app).post("/api/images/batch").send({});
    expect(enqueue1.status).toBe(202);
    const enqueue2 = await request(app).post("/api/images/batch").send({});
    expect(enqueue2.status).toBe(200);
    expect(enqueue2.body.batchRunId).toBe(enqueue1.body.batchRunId);

    // Tenant isolation: tenant B sees zero images from default tenant.
    const tenantBImages = await request(app).get("/api/images").set("X-Tenant-Id", "tenant-b");
    expect(tenantBImages.status).toBe(200);
    expect(tenantBImages.body.total).toBe(0);

    await drainQueue({
      workerId: "test-worker",
      jobsRepo: repos.jobsRepo,
      handlers,
      logger,
      retryBaseMs: 1,
      leaseSeconds: 120
    });

    const imagesRes = await request(app).get("/api/images?limit=100");
    expect(imagesRes.body.total).toBe(50);
    const flagged = imagesRes.body.items.filter((i: { status: string }) => i.status === "flagged");
    expect(flagged.length).toBeGreaterThanOrEqual(2);

    // Create and embed all 12 eval posts.
    const evalPosts = JSON.parse(readFileSync(resolve(process.cwd(), "eval/posts.json"), "utf8")) as EvalPost[];
    const postIds = new Map<string, string>();
    for (const ep of evalPosts) {
      const createRes = await request(app).post("/api/posts").send({
        slug: ep.slug,
        title: ep.title,
        body: ep.body,
        category: ep.category
      });
      expect(createRes.status).toBe(201);
      postIds.set(ep.slug, createRes.body.post.id);
    }

    // Duplicate slug returns 409; blank post returns 400.
    const dupRes = await request(app).post("/api/posts").send({
      slug: evalPosts[0]!.slug,
      title: evalPosts[0]!.title,
      body: evalPosts[0]!.body,
      category: evalPosts[0]!.category
    });
    expect(dupRes.status).toBe(409);
    const badRes = await request(app).post("/api/posts").send({ slug: "BAD SLUG", title: "x", body: "y", category: "" });
    expect(badRes.status).toBe(400);

    await drainQueue({
      workerId: "test-worker",
      jobsRepo: repos.jobsRepo,
      handlers,
      logger,
      retryBaseMs: 1,
      leaseSeconds: 120
    });

    // PROBE 2, 4, 5: evaluate all 12 posts.
    const evalResults: EvalPostResult[] = [];
    for (const ep of evalPosts) {
      const matchRes = await request(app).get(`/api/posts/${postIds.get(ep.slug)}/images`);
      expect(matchRes.status).toBe(200);
      const top = matchRes.body.suggestions[0];
      evalResults.push({
        slug: ep.slug,
        expectedImageFile: ep.expectedImageFile,
        expectedSubjectSlug: ep.expectedSubjectSlug,
        outcome: matchRes.body.outcome,
        topImageFile: top?.image.fileName ?? null,
        topSubjectSlug: top?.image.canonicalSubject ?? null,
        reasons: matchRes.body.noMatch ? [matchRes.body.noMatch.message] : []
      });
    }
    const summary = summarizeEval(evalResults);
    expect(summary.top1Precision).toBe(1.0);
    expect(summary.noMatchAccuracy).toBe(1.0);

    // PROBE 3: force wolf on fox post -> rejected with animal category mismatch.
    const wolfImg = imagesRes.body.items.find((i: { fileName: string }) => i.fileName === "gray-wolf-01.jpg");
    const forcedRes = await request(app)
      .post(`/api/posts/${postIds.get("eval-red-fox-plain")}/images/check`)
      .send({ imageId: wolfImg.id });
    expect(forcedRes.status).toBe(200);
    expect(forcedRes.body.decision).toBe("rejected");
    expect(forcedRes.body.message).toContain("Animal category mismatch: expected red fox, detected gray wolf");

    // Review workflow: approve accepted suggestion (201), replay (200), conflict (409).
    const acceptedList = await request(app).get("/api/suggestions?decision=accepted");
    const sugId = acceptedList.body.items[0].id as string;
    const rev1 = await request(app)
      .post(`/api/suggestions/${sugId}/review`)
      .send({ action: "approve", reviewer: "curator", note: "Sharp red fox photo" });
    expect(rev1.status).toBe(201);
    const rev2 = await request(app)
      .post(`/api/suggestions/${sugId}/review`)
      .send({ action: "approve", reviewer: "curator", note: "Sharp red fox photo" });
    expect(rev2.status).toBe(200);
    const rev3 = await request(app)
      .post(`/api/suggestions/${sugId}/review`)
      .send({ action: "reject", reviewer: "curator" });
    expect(rev3.status).toBe(409);

    // PROBE 6: every vision + embedding call attributed in costs API.
    const costsRes = await request(app).get("/api/costs");
    expect(costsRes.status).toBe(200);
    expect(costsRes.body.calls).toBe(50 + 48 + 12); // 50 vision + 48 tagged image embeds + 12 post embeds
    expect(costsRes.body.totalBilledUsd).toBe(0);
    expect(costsRes.body.totalEstimatedUsd).toBeGreaterThan(0);
  });
});
