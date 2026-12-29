import type { Pool } from "pg";
import { FakeAiProvider } from "./ai/fake-provider.js";
import { GeminiAiProvider } from "./ai/gemini-provider.js";
import type { AiProvider } from "./ai/provider.js";
import { createApp } from "./app.js";
import type { AppConfig } from "./config.js";
import { PgCostsRepository } from "./data/costs-repo.js";
import { PgEmbeddingsRepository } from "./data/embeddings-repo.js";
import { PgImagesRepository } from "./data/images-repo.js";
import { PgJobsRepository } from "./data/jobs-repo.js";
import { checkDbHealth, createPool } from "./data/pool.js";
import { PgPostsRepository } from "./data/posts-repo.js";
import { PgReviewsRepository } from "./data/reviews-repo.js";
import { PgSuggestionsRepository } from "./data/suggestions-repo.js";
import { PgTenantsRepository } from "./data/tenants-repo.js";
import { loadPricing } from "./domain/cost.js";
import { loadTaxonomy } from "./domain/taxonomy.js";
import { createBatchesRouter } from "./http/routes/batches.js";
import { createCostsRouter } from "./http/routes/costs.js";
import { createImagesRouter } from "./http/routes/images.js";
import { createPostsRouter } from "./http/routes/posts.js";
import { createSuggestionsRouter } from "./http/routes/suggestions.js";
import { createJobHandlers } from "./jobs/handlers.js";
import { createLogger, type Logger } from "./logger.js";
import { createBatchService } from "./services/batch-service.js";
import { createEmbeddingService } from "./services/embedding-service.js";
import { createMatchingService } from "./services/matching-service.js";
import { createPostService } from "./services/post-service.js";
import { createReviewService } from "./services/review-service.js";
import { createTaggingService } from "./services/tagging-service.js";

export function createAiProviderFromConfig(config: AppConfig): AiProvider {
  if (config.AI_PROVIDER === "gemini") {
    return new GeminiAiProvider({
      apiKey: config.GEMINI_API_KEY!,
      visionModel: config.VISION_MODEL,
      embeddingModel: config.EMBEDDING_MODEL
    });
  }
  return new FakeAiProvider();
}

export interface AppContext {
  config: AppConfig;
  logger: Logger;
  pool: Pool;
  provider: AiProvider;
  tenantsRepo: PgTenantsRepository;
  imagesRepo: PgImagesRepository;
  postsRepo: PgPostsRepository;
  embeddingsRepo: PgEmbeddingsRepository;
  jobsRepo: PgJobsRepository;
  costsRepo: PgCostsRepository;
  suggestionsRepo: PgSuggestionsRepository;
  reviewsRepo: PgReviewsRepository;
  batchService: ReturnType<typeof createBatchService>;
  taggingService: ReturnType<typeof createTaggingService>;
  embeddingService: ReturnType<typeof createEmbeddingService>;
  postService: ReturnType<typeof createPostService>;
  matchingService: ReturnType<typeof createMatchingService>;
  reviewService: ReturnType<typeof createReviewService>;
  handlers: ReturnType<typeof createJobHandlers>;
}

export function createAppContext(config: AppConfig, options?: { pool?: Pool; provider?: AiProvider }): AppContext {
  const logger = createLogger(config.LOG_LEVEL);
  const pool = options?.pool ?? createPool(config.DATABASE_URL);
  const provider = options?.provider ?? createAiProviderFromConfig(config);
  const taxonomy = loadTaxonomy();
  const pricing = loadPricing();

  const tenantsRepo = new PgTenantsRepository(pool);
  const imagesRepo = new PgImagesRepository(pool);
  const postsRepo = new PgPostsRepository(pool);
  const embeddingsRepo = new PgEmbeddingsRepository(pool);
  const jobsRepo = new PgJobsRepository(pool);
  const costsRepo = new PgCostsRepository(pool);
  const suggestionsRepo = new PgSuggestionsRepository(pool);
  const reviewsRepo = new PgReviewsRepository(pool);

  const batchService = createBatchService({
    tenantsRepo,
    imagesRepo,
    jobsRepo,
    maxTagAttempts: config.MAX_TAG_ATTEMPTS
  });

  const taggingService = createTaggingService({
    imagesRepo,
    costsRepo,
    provider,
    taxonomy,
    pricing,
    minImageConfidence: config.MIN_IMAGE_CONFIDENCE,
    dailyBudgetUsd: config.DAILY_BUDGET_USD,
    runBudgetUsd: config.RUN_BUDGET_USD
  });

  const embeddingService = createEmbeddingService({
    imagesRepo,
    postsRepo,
    embeddingsRepo,
    costsRepo,
    provider,
    pricing,
    embeddingDimensions: config.EMBEDDING_DIMENSIONS,
    maxEmbedChars: config.MAX_EMBED_CHARS,
    dailyBudgetUsd: config.DAILY_BUDGET_USD,
    runBudgetUsd: config.RUN_BUDGET_USD
  });

  const postService = createPostService({
    tenantsRepo,
    postsRepo,
    embeddingsRepo,
    jobsRepo,
    taxonomy,
    embeddingModel: provider.embeddingModel,
    maxAttempts: config.MAX_TAG_ATTEMPTS
  });

  const matchingService = createMatchingService({
    postsRepo,
    imagesRepo,
    embeddingsRepo,
    suggestionsRepo,
    taxonomy,
    embeddingModel: provider.embeddingModel,
    embeddingDimensions: config.EMBEDDING_DIMENSIONS,
    minSimilarity: config.MIN_SIMILARITY,
    minImageConfidence: config.MIN_IMAGE_CONFIDENCE,
    matchTopK: config.MATCH_TOP_K
  });

  const reviewService = createReviewService({
    suggestionsRepo,
    reviewsRepo
  });

  const handlers = createJobHandlers({
    processTagImageItem: taggingService.processTagImageItem,
    processEmbedImageItem: embeddingService.processEmbedImageItem,
    processEmbedPostItem: embeddingService.processEmbedPostItem
  });

  return {
    config,
    logger,
    pool,
    provider,
    tenantsRepo,
    imagesRepo,
    postsRepo,
    embeddingsRepo,
    jobsRepo,
    costsRepo,
    suggestionsRepo,
    reviewsRepo,
    batchService,
    taggingService,
    embeddingService,
    postService,
    matchingService,
    reviewService,
    handlers
  };
}

export function buildExpressApp(ctx: AppContext) {
  return createApp({
    config: ctx.config,
    logger: ctx.logger,
    checkDb: () => checkDbHealth(ctx.pool),
    routers: [
      { path: "/api/images/batch", router: createBatchesRouter(ctx.batchService) },
      {
        path: "/api/images",
        router: createImagesRouter({
          imagesRepo: ctx.imagesRepo,
          costsRepo: ctx.costsRepo,
          getRecentSuggestions: (tenantId, imageId) =>
            ctx.suggestionsRepo.listRecentForImage(tenantId, imageId, 10)
        })
      },
      {
        path: "/api/posts",
        router: createPostsRouter({
          postService: ctx.postService,
          matchingService: ctx.matchingService
        })
      },
      { path: "/api/suggestions", router: createSuggestionsRouter(ctx.reviewService) },
      {
        path: "/api/costs",
        router: createCostsRouter({
          costsRepo: ctx.costsRepo,
          dailyBudgetUsd: ctx.config.DAILY_BUDGET_USD
        })
      }
    ]
  });
}
