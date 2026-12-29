import type { EmbeddingsRepository } from "../data/embeddings-repo.js";
import type { PostsRepository } from "../data/posts-repo.js";
import type { TenantsRepository } from "../data/tenants-repo.js";
import { AppError } from "../domain/errors.js";
import { derivePostIntent } from "../domain/post-intent.js";
import type { Taxonomy } from "../domain/taxonomy.js";
import type { JobsRepository } from "../jobs/queue.js";

export interface PostServiceDeps {
  tenantsRepo: TenantsRepository;
  postsRepo: PostsRepository;
  embeddingsRepo: EmbeddingsRepository;
  jobsRepo: JobsRepository;
  taxonomy: Taxonomy;
  embeddingModel: string;
  maxAttempts: number;
}

export function createPostService(deps: PostServiceDeps) {
  async function createPost(
    tenantId: string,
    input: { slug: string; title: string; body: string; category: string }
  ) {
    await deps.tenantsRepo.ensureTenant(tenantId);
    const { post, inserted } = await deps.postsRepo.insert({ tenantId, ...input });
    if (!inserted) {
      throw new AppError(409, "POST_SLUG_TAKEN", `Post slug "${input.slug}" already exists`);
    }
    const batch = await deps.jobsRepo.enqueuePostEmbedJob(tenantId, post.id, deps.maxAttempts);
    return {
      post,
      embedding: {
        batchRunId: batch.id,
        status: "queued" as const
      }
    };
  }

  async function listPosts(tenantId: string, slug?: string) {
    const items = await deps.postsRepo.list(tenantId, slug);
    return { items };
  }

  async function getPostDetail(tenantId: string, postId: string) {
    const post = await deps.postsRepo.getById(tenantId, postId);
    if (!post) {
      throw new AppError(404, "POST_NOT_FOUND", `Post ${postId} not found`);
    }
    const embedding = await deps.embeddingsRepo.getPostEmbedding(tenantId, post.id, deps.embeddingModel);
    let embeddingStatus: "pending" | "ready" | "failed" = "pending";
    if (embedding) {
      embeddingStatus = "ready";
    } else {
      const latestItem = await deps.jobsRepo.getLatestPostEmbedItem(tenantId, post.id);
      if (latestItem && (latestItem.status === "dead" || latestItem.status === "failed")) {
        embeddingStatus = "failed";
      }
    }

    return {
      post,
      intent: derivePostIntent(post, deps.taxonomy),
      embeddingStatus
    };
  }

  return { createPost, listPosts, getPostDetail };
}
