import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig } from "../src/config.js";
import { createAppContext, type AppContext } from "../src/container.js";
import type { EvalPost } from "../src/domain/eval.js";
import { drainQueue } from "../src/jobs/worker-loop.js";
import type { CorpusManifest } from "./download-corpus.js";
import { runMigrations } from "./migrate.js";

export interface SeedSummary {
  images: { total: number; tagged: number; flagged: number; failed: number };
  posts: { total: number; embedded: number; pending: number };
  cost: { totalEstimatedUsd: number; totalBilledUsd: number; calls: number };
}

export async function runSeed(
  ctx: AppContext,
  deps: { manifest: CorpusManifest; evalPosts: EvalPost[]; tenantId?: string }
): Promise<SeedSummary> {
  const tenantId = deps.tenantId ?? "default";
  await runMigrations(ctx.pool);
  await ctx.tenantsRepo.ensureTenant(tenantId, tenantId === "default" ? "Default Tenant" : tenantId);

  for (const entry of deps.manifest.entries) {
    await ctx.imagesRepo.insertIfAbsent({
      tenantId,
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

  for (const ep of deps.evalPosts) {
    const { post, inserted } = await ctx.postsRepo.insert({
      tenantId,
      slug: ep.slug,
      title: ep.title,
      body: ep.body,
      category: ep.category
    });
    const hasEmbed = await ctx.embeddingsRepo.getPostEmbedding(
      tenantId,
      post.id,
      ctx.provider.embeddingModel
    );
    if (inserted || !hasEmbed) {
      await ctx.jobsRepo.enqueuePostEmbedJob(tenantId, post.id, ctx.config.MAX_TAG_ATTEMPTS);
    }
  }

  const pendingImages = await ctx.imagesRepo.selectIdsForBatch(tenantId);
  if (pendingImages.ids.length > 0) {
    await ctx.jobsRepo.enqueueImageIngestBatch(
      tenantId,
      pendingImages.ids,
      ctx.config.MAX_TAG_ATTEMPTS
    );
  }

  const workerOptions = {
    workerId: "seed-worker",
    jobsRepo: ctx.jobsRepo,
    handlers: ctx.handlers,
    logger: ctx.logger,
    retryBaseMs: ctx.config.RETRY_BASE_MS,
    leaseSeconds: ctx.config.WORKER_LEASE_SECONDS
  };

  const delayBetweenItemsMs = ctx.config.AI_PROVIDER === "gemini" ? 4500 : 0;
  await drainQueue(workerOptions, 500, delayBetweenItemsMs);

  // Wait for rate-limit retry backoffs or items claimed by a concurrent worker.
  for (let waitIter = 0; waitIter < 300; waitIter++) {
    const activeRes = await ctx.pool.query<{ active: number }>(
      `SELECT count(*)::int AS active
       FROM job_items j
       JOIN batch_runs b ON b.id = j.batch_run_id
       WHERE b.tenant_id = $1 AND j.status IN ('queued', 'running')`,
      [tenantId]
    );
    const active = activeRes.rows[0]?.active ?? 0;
    if (active === 0) {
      break;
    }
    if (waitIter % 5 === 0) {
      ctx.logger.info("seed_waiting_for_jobs", { tenantId, active, waitIter });
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
    await drainQueue(workerOptions, 500, delayBetweenItemsMs);
  }

  const allImages = await ctx.imagesRepo.list(tenantId, { limit: 100, offset: 0 });
  let tagged = 0;
  let flagged = 0;
  let failed = 0;
  for (const img of allImages.items) {
    if (img.status === "tagged") tagged += 1;
    if (img.status === "flagged") flagged += 1;
    if (img.status === "failed") failed += 1;
  }

  const allPosts = await ctx.postsRepo.list(tenantId);
  let embedded = 0;
  for (const p of allPosts) {
    const emb = await ctx.embeddingsRepo.getPostEmbedding(tenantId, p.id, ctx.provider.embeddingModel);
    if (emb) embedded += 1;
  }

  const costs = await ctx.costsRepo.getSummary(tenantId);
  return {
    images: { total: allImages.total, tagged, flagged, failed },
    posts: { total: allPosts.length, embedded, pending: allPosts.length - embedded },
    cost: {
      totalEstimatedUsd: costs.totalEstimatedUsd,
      totalBilledUsd: costs.totalBilledUsd,
      calls: costs.calls
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const ctx = createAppContext(config);
  const manifest = JSON.parse(
    readFileSync(resolve(process.cwd(), "corpus/manifest.json"), "utf8")
  ) as CorpusManifest;
  const evalPosts = JSON.parse(
    readFileSync(resolve(process.cwd(), "eval/posts.json"), "utf8")
  ) as EvalPost[];

  runSeed(ctx, { manifest, evalPosts })
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      if (summary.images.failed > 0 || summary.posts.pending > 0) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    })
    .finally(async () => {
      await ctx.pool.end();
    });
}
