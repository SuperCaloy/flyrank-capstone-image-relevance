import { randomUUID } from "node:crypto";
import type { AiCallRecord, CostsRepository, CostSummary, RecordAiCallInput } from "../../src/data/costs-repo.js";
import type { EmbeddingRecord, EmbeddingsRepository, VectorCandidateRow } from "../../src/data/embeddings-repo.js";
import type { CreateImageInput, ImageMetadataRecord, ImageRecord, ImagesFilter, ImagesRepository, ImageWithMetadata } from "../../src/data/images-repo.js";
import type { PostRecord, PostsRepository } from "../../src/data/posts-repo.js";
import type { ReviewRecord, ReviewsRepository } from "../../src/data/reviews-repo.js";
import type { CreateMatchRunInput, MatchRunRecord, SuggestionDetail, SuggestionListItem, SuggestionRecord, SuggestionsFilter, SuggestionsRepository } from "../../src/data/suggestions-repo.js";
import type { TenantsRepository } from "../../src/data/tenants-repo.js";
import type { BatchDetail, BatchStatus, BatchSummary, JobItem, JobsRepository } from "../../src/jobs/queue.js";

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.round((dot / (Math.sqrt(normA) * Math.sqrt(normB))) * 100_000) / 100_000;
}

function round8(v: number): number {
  return Math.round(v * 100_000_000) / 100_000_000;
}

export function createInMemoryRepos() {
  const tenants = new Set<string>(["default"]);
  const images = new Map<string, ImageRecord>();
  const imageMeta = new Map<string, ImageMetadataRecord>();
  const imageEmbeds = new Map<string, EmbeddingRecord>();
  const posts = new Map<string, PostRecord>();
  const postEmbeds = new Map<string, EmbeddingRecord>();
  const batches = new Map<string, BatchSummary>();
  const jobs = new Map<string, JobItem>();
  const aiCalls: AiCallRecord[] = [];
  const matchRuns = new Map<string, MatchRunRecord>();
  const suggestions = new Map<string, SuggestionRecord>();
  const reviews = new Map<string, ReviewRecord>();

  const tenantsRepo: TenantsRepository = {
    ensureTenant: async (tenantId) => {
      tenants.add(tenantId);
    }
  };

  const toImageWithMeta = (img: ImageRecord): ImageWithMetadata => ({
    ...img,
    metadata: imageMeta.get(img.id) ?? null,
    hasEmbedding: imageEmbeds.has(img.id)
  });

  const imagesRepo: ImagesRepository = {
    insertIfAbsent: async (input: CreateImageInput) => {
      const existing = [...images.values()].find(
        (i) => i.tenantId === input.tenantId && i.sha256 === input.sha256
      );
      if (existing) return { image: existing, inserted: false };
      const rec: ImageRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        fileName: input.fileName,
        relativePath: input.relativePath,
        sha256: input.sha256,
        source: input.source,
        sourceUrl: input.sourceUrl,
        photographer: input.photographer,
        license: input.license,
        licenseUrl: input.licenseUrl,
        width: input.width ?? null,
        height: input.height ?? null,
        status: "pending",
        failureReason: null,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      images.set(rec.id, rec);
      return { image: rec, inserted: true };
    },
    getById: async (tenantId, id) => {
      const img = images.get(id);
      if (!img || img.tenantId !== tenantId) return null;
      return toImageWithMeta(img);
    },
    list: async (tenantId, filter: ImagesFilter) => {
      const matched = [...images.values()]
        .filter((img) => img.tenantId === tenantId)
        .map(toImageWithMeta)
        .filter((img) => {
          if (filter.status && img.status !== filter.status) return false;
          if (filter.category && img.metadata?.category.toLowerCase() !== filter.category.toLowerCase()) return false;
          if (
            filter.subject &&
            img.metadata?.canonicalSubject?.toLowerCase() !== filter.subject.toLowerCase() &&
            img.metadata?.subject.toLowerCase() !== filter.subject.toLowerCase()
          ) {
            return false;
          }
          return true;
        });
      return {
        items: matched.slice(filter.offset, filter.offset + filter.limit),
        total: matched.length
      };
    },
    selectIdsForBatch: async (tenantId, imageIds) => {
      if (imageIds && imageIds.length > 0) {
        const unique = [...new Set(imageIds)];
        const ids = unique.filter((id) => images.get(id)?.tenantId === tenantId);
        const missingIds = unique.filter((id) => !ids.includes(id));
        return { ids, missingIds };
      }
      const ids = [...images.values()]
        .filter((i) => i.tenantId === tenantId && (i.status === "pending" || i.status === "failed"))
        .map((i) => i.id);
      return { ids, missingIds: [] };
    },
    saveMetadataAndStatus: async ({ imageId, status, metadata }) => {
      const img = images.get(imageId);
      if (!img) return;
      imageMeta.set(imageId, { imageId, ...metadata });
      img.status = status;
      img.failureReason = null;
      img.updatedAt = new Date();
    },
    markFailed: async (imageId, reason) => {
      const img = images.get(imageId);
      if (!img) return;
      img.status = "failed";
      img.failureReason = reason;
      img.updatedAt = new Date();
    }
  };

  const postsRepo: PostsRepository = {
    insert: async (input) => {
      const existing = [...posts.values()].find(
        (p) => p.tenantId === input.tenantId && p.slug === input.slug
      );
      if (existing) return { post: existing, inserted: false };
      const rec: PostRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        slug: input.slug,
        title: input.title,
        body: input.body,
        category: input.category.toLowerCase(),
        createdAt: new Date(),
        updatedAt: new Date()
      };
      posts.set(rec.id, rec);
      return { post: rec, inserted: true };
    },
    getById: async (tenantId, id) => {
      const p = posts.get(id);
      return p && p.tenantId === tenantId ? p : null;
    },
    getBySlug: async (tenantId, slug) => {
      return [...posts.values()].find((p) => p.tenantId === tenantId && p.slug === slug) ?? null;
    },
    list: async (tenantId, slug) => {
      return [...posts.values()].filter(
        (p) => p.tenantId === tenantId && (!slug || p.slug === slug)
      );
    }
  };

  const embeddingsRepo: EmbeddingsRepository = {
    upsertImageEmbedding: async (imageId, record) => {
      imageEmbeds.set(imageId, record);
    },
    getImageEmbedding: async (tenantId, imageId, model) => {
      if (images.get(imageId)?.tenantId !== tenantId) return null;
      const emb = imageEmbeds.get(imageId);
      return emb && emb.model === model ? emb : null;
    },
    upsertPostEmbedding: async (postId, record) => {
      postEmbeds.set(postId, record);
    },
    getPostEmbedding: async (tenantId, postId, model) => {
      if (posts.get(postId)?.tenantId !== tenantId) return null;
      const emb = postEmbeds.get(postId);
      return emb && emb.model === model ? emb : null;
    },
    findNearestTaggedImages: async ({ tenantId, model, dimensions, queryVector, limit }) => {
      const rows: VectorCandidateRow[] = [];
      for (const img of images.values()) {
        if (img.tenantId !== tenantId || img.status !== "tagged") continue;
        const meta = imageMeta.get(img.id);
        const emb = imageEmbeds.get(img.id);
        if (!meta || !emb || emb.model !== model || emb.dimensions !== dimensions) continue;
        rows.push({
          imageId: img.id,
          fileName: img.fileName,
          relativePath: img.relativePath,
          status: img.status,
          subject: meta.subject,
          canonicalSubject: meta.canonicalSubject,
          category: meta.category,
          attributes: meta.attributes,
          caption: meta.caption,
          confidence: meta.confidence,
          similarity: cosine(queryVector, emb.vector)
        });
      }
      return rows.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
    },
    getCandidateWithSimilarity: async ({ tenantId, model, dimensions, queryVector, imageId }) => {
      const img = images.get(imageId);
      const meta = imageMeta.get(imageId);
      const emb = imageEmbeds.get(imageId);
      if (!img || img.tenantId !== tenantId || !meta || !emb || emb.model !== model || emb.dimensions !== dimensions) {
        return null;
      }
      return {
        imageId: img.id,
        fileName: img.fileName,
        relativePath: img.relativePath,
        status: img.status,
        subject: meta.subject,
        canonicalSubject: meta.canonicalSubject,
        category: meta.category,
        attributes: meta.attributes,
        caption: meta.caption,
        confidence: meta.confidence,
        similarity: cosine(queryVector, emb.vector)
      };
    }
  };

  const jobsRepo: JobsRepository = {
    enqueueImageIngestBatch: async (tenantId, imageIds, maxAttempts) => {
      const active = [...batches.values()].find(
        (b) => b.tenantId === tenantId && b.kind === "image_ingest" && (b.status === "queued" || b.status === "running")
      );
      if (active) {
        return { batch: { ...active, deduplicated: true }, created: false };
      }
      const unique = [...new Set(imageIds)];
      const batch: BatchSummary = {
        id: randomUUID(),
        tenantId,
        kind: "image_ingest",
        status: unique.length === 0 ? "completed" : "queued",
        total: unique.length * 2,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: unique.length === 0 ? new Date() : null
      };
      batches.set(batch.id, batch);
      for (const imageId of unique) {
        const tagId = randomUUID();
        jobs.set(tagId, {
          id: tagId,
          batchRunId: batch.id,
          tenantId,
          stage: "tag_image",
          imageId,
          postId: null,
          dependsOnItemId: null,
          status: "queued",
          attempts: 0,
          maxAttempts,
          runAfter: new Date(0),
          lockedBy: null,
          lockedAt: null,
          lastError: null
        });
        const embedId = randomUUID();
        jobs.set(embedId, {
          id: embedId,
          batchRunId: batch.id,
          tenantId,
          stage: "embed_image",
          imageId,
          postId: null,
          dependsOnItemId: tagId,
          status: "queued",
          attempts: 0,
          maxAttempts,
          runAfter: new Date(0),
          lockedBy: null,
          lockedAt: null,
          lastError: null
        });
      }
      return { batch, created: true };
    },
    enqueuePostEmbedJob: async (tenantId, postId, maxAttempts) => {
      const batch: BatchSummary = {
        id: randomUUID(),
        tenantId,
        kind: "post_embed",
        status: "queued",
        total: 1,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: null
      };
      batches.set(batch.id, batch);
      const id = randomUUID();
      jobs.set(id, {
        id,
        batchRunId: batch.id,
        tenantId,
        stage: "embed_post",
        imageId: null,
        postId,
        dependsOnItemId: null,
        status: "queued",
        attempts: 0,
        maxAttempts,
        runAfter: new Date(0),
        lockedBy: null,
        lockedAt: null,
        lastError: null
      });
      return batch;
    },
    getBatchDetail: async (tenantId, batchRunId): Promise<BatchDetail | null> => {
      const batch = batches.get(batchRunId);
      if (!batch || batch.tenantId !== tenantId) return null;
      const items = [...jobs.values()].filter((j) => j.batchRunId === batchRunId);
      const counts = { queued: 0, running: 0, succeeded: 0, flagged: 0, failed: 0, dead: 0, skipped: 0 };
      for (const i of items) counts[i.status] += 1;
      return { ...batch, counts, items };
    },
    getLatestPostEmbedItem: async (tenantId, postId) => {
      return [...jobs.values()].reverse().find((j) => j.tenantId === tenantId && j.postId === postId) ?? null;
    },
    claimNextItem: async (workerId, now = new Date()) => {
      const item = [...jobs.values()].find((j) => {
        if (j.status !== "queued" || j.runAfter > now) return false;
        if (!j.dependsOnItemId) return true;
        return jobs.get(j.dependsOnItemId)?.status === "succeeded";
      });
      if (!item) return null;
      item.status = "running";
      item.lockedBy = workerId;
      item.lockedAt = now;
      item.attempts += 1;
      const b = batches.get(item.batchRunId);
      if (b && b.status === "queued") {
        b.status = "running";
        b.startedAt = now;
      }
      return { ...item };
    },
    markSucceeded: async (itemId) => {
      const item = jobs.get(itemId);
      if (!item) return;
      item.status = "succeeded";
      item.lockedBy = null;
      item.lockedAt = null;
      await jobsRepo.recomputeBatchStatus(item.batchRunId);
    },
    markFlaggedAndSkipDependents: async (itemId, reason) => {
      const item = jobs.get(itemId);
      if (!item) return;
      item.status = "flagged";
      item.lastError = reason;
      item.lockedBy = null;
      item.lockedAt = null;
      for (const j of jobs.values()) {
        if (j.dependsOnItemId === itemId && j.status === "queued") {
          j.status = "skipped";
          j.lastError = reason;
        }
      }
      await jobsRepo.recomputeBatchStatus(item.batchRunId);
    },
    markDeadAndSkipDependents: async (itemId, errorCode) => {
      const item = jobs.get(itemId)!;
      item.status = "dead";
      item.lastError = errorCode;
      item.lockedBy = null;
      item.lockedAt = null;
      for (const j of jobs.values()) {
        if (j.dependsOnItemId === itemId && j.status === "queued") {
          j.status = "skipped";
          j.lastError = `DEPENDENCY_DEAD: ${errorCode}`;
        }
      }
      await jobsRepo.recomputeBatchStatus(item.batchRunId);
      return { ...item };
    },
    scheduleRetry: async (itemId, runAfter, errorCode) => {
      const item = jobs.get(itemId);
      if (!item) return;
      item.status = "queued";
      item.runAfter = runAfter;
      item.lastError = errorCode;
      item.lockedBy = null;
      item.lockedAt = null;
    },
    reclaimStaleLeases: async () => 0,
    recomputeBatchStatus: async (batchRunId): Promise<BatchStatus> => {
      const items = [...jobs.values()].filter((j) => j.batchRunId === batchRunId);
      const active = items.some((i) => i.status === "queued" || i.status === "running");
      if (active) return "running";
      const hasFail = items.some((i) => i.status === "dead" || i.status === "failed");
      const status: BatchStatus = hasFail ? "completed_with_failures" : "completed";
      const b = batches.get(batchRunId);
      if (b) {
        b.status = status;
        b.finishedAt = new Date();
      }
      return status;
    }
  };

  const costsRepo: CostsRepository = {
    recordCall: async (input: RecordAiCallInput) => {
      const rec: AiCallRecord = { ...input, id: randomUUID(), createdAt: new Date() };
      aiCalls.push(rec);
      return rec;
    },
    getSpentTodayUsd: async (tenantId) =>
      round8(aiCalls.filter((c) => c.tenantId === tenantId).reduce((acc, c) => acc + c.estimatedCostUsd, 0)),
    getRunSpentUsd: async (tenantId, batchRunId) =>
      round8(
        aiCalls
          .filter((c) => c.tenantId === tenantId && c.batchRunId === batchRunId)
          .reduce((acc, c) => acc + c.estimatedCostUsd, 0)
      ),
    getSummary: async (tenantId, batchRunId): Promise<CostSummary> => {
      const scoped = aiCalls.filter(
        (c) => c.tenantId === tenantId && (!batchRunId || c.batchRunId === batchRunId)
      );
      const byModel = new Map<string, { calls: number; est: number; billed: number }>();
      const byOp = new Map<string, { calls: number; est: number; billed: number }>();
      for (const c of scoped) {
        const m = byModel.get(c.model) ?? { calls: 0, est: 0, billed: 0 };
        m.calls += 1;
        m.est += c.estimatedCostUsd;
        m.billed += c.billedCostUsd;
        byModel.set(c.model, m);
        const o = byOp.get(c.operation) ?? { calls: 0, est: 0, billed: 0 };
        o.calls += 1;
        o.est += c.estimatedCostUsd;
        o.billed += c.billedCostUsd;
        byOp.set(c.operation, o);
      }
      return {
        totalEstimatedUsd: round8(scoped.reduce((acc, c) => acc + c.estimatedCostUsd, 0)),
        totalBilledUsd: round8(scoped.reduce((acc, c) => acc + c.billedCostUsd, 0)),
        calls: scoped.length,
        byModel: [...byModel.entries()].map(([model, v]) => ({
          model,
          calls: v.calls,
          estimatedUsd: round8(v.est),
          billedUsd: round8(v.billed)
        })),
        byOperation: [...byOp.entries()].map(([operation, v]) => ({
          operation: operation as "vision" | "embedding",
          calls: v.calls,
          estimatedUsd: round8(v.est),
          billedUsd: round8(v.billed)
        })),
        byDay: []
      };
    },
    listRecentForTarget: async (tenantId, targetType, targetId, limit = 10) =>
      aiCalls
        .filter((c) => c.tenantId === tenantId && c.targetType === targetType && c.targetId === targetId)
        .slice(0, limit)
  };

  const toListItem = (s: SuggestionRecord): SuggestionListItem => {
    const img = images.get(s.imageId)!;
    const meta = imageMeta.get(s.imageId);
    const post = posts.get(s.postId)!;
    const rev = reviews.get(s.id);
    return {
      ...s,
      imageFileName: img.fileName,
      imageSubject: meta?.subject ?? null,
      imageCategory: meta?.category ?? null,
      postTitle: post.title,
      postSlug: post.slug,
      review: rev
        ? { action: rev.action, reviewer: rev.reviewer, note: rev.note, updatedAt: rev.updatedAt }
        : null
    };
  };

  const suggestionsRepo: SuggestionsRepository = {
    createMatchRunWithSuggestions: async (input: CreateMatchRunInput) => {
      const run: MatchRunRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        postId: input.postId,
        mode: input.mode,
        outcome: input.outcome,
        thresholds: input.thresholds,
        noMatch: input.noMatch,
        createdAt: new Date()
      };
      matchRuns.set(run.id, run);
      const created: SuggestionRecord[] = input.suggestions.map((s) => {
        const rec: SuggestionRecord = {
          id: randomUUID(),
          tenantId: input.tenantId,
          runId: run.id,
          postId: input.postId,
          imageId: s.imageId,
          rankOrder: s.rankOrder,
          similarity: s.similarity,
          confidence: s.confidence,
          finalScore: s.finalScore,
          decision: s.decision,
          reasons: s.reasons,
          createdAt: new Date()
        };
        suggestions.set(rec.id, rec);
        return rec;
      });
      return { run, suggestions: created };
    },
    list: async (tenantId, filter: SuggestionsFilter) => {
      return [...suggestions.values()]
        .filter((s) => s.tenantId === tenantId)
        .filter((s) => !filter.postId || s.postId === filter.postId)
        .filter((s) => !filter.decision || s.decision === filter.decision)
        .filter((s) => {
          const has = reviews.has(s.id);
          if (filter.reviewed === true) return has;
          if (filter.reviewed === false) return !has;
          return true;
        })
        .map(toListItem);
    },
    listRecentForImage: async (tenantId, imageId, limit = 10) =>
      [...suggestions.values()]
        .filter((s) => s.tenantId === tenantId && s.imageId === imageId)
        .slice(0, limit)
        .map(toListItem),
    getDetail: async (tenantId, suggestionId): Promise<SuggestionDetail | null> => {
      const s = suggestions.get(suggestionId);
      if (!s || s.tenantId !== tenantId) return null;
      const base = toListItem(s);
      const meta = imageMeta.get(s.imageId);
      const img = images.get(s.imageId)!;
      const post = posts.get(s.postId)!;
      const run = matchRuns.get(s.runId)!;
      return {
        ...base,
        imageCaption: meta?.caption ?? null,
        imageAttributes: meta?.attributes ?? [],
        imageStatus: img.status,
        imageFlagReason: meta?.flagReason ?? null,
        postCategory: post.category,
        thresholds: run.thresholds
      };
    }
  };

  const reviewsRepo: ReviewsRepository = {
    insertIfAbsent: async (input) => {
      const existing = reviews.get(input.suggestionId);
      if (existing) return { review: existing, created: false };
      const rec: ReviewRecord = { ...input, createdAt: new Date(), updatedAt: new Date() };
      reviews.set(input.suggestionId, rec);
      return { review: rec, created: true };
    }
  };

  return {
    tenantsRepo,
    imagesRepo,
    postsRepo,
    embeddingsRepo,
    jobsRepo,
    costsRepo,
    suggestionsRepo,
    reviewsRepo
  };
}
