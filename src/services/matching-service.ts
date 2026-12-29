import type { EmbeddingsRepository } from "../data/embeddings-repo.js";
import type { ImagesRepository } from "../data/images-repo.js";
import type { PostsRepository } from "../data/posts-repo.js";
import type { MatchRunThresholds, NoMatchInfo, SuggestionsRepository } from "../data/suggestions-repo.js";
import { AppError } from "../domain/errors.js";
import { evaluateCandidate } from "../domain/guard.js";
import { derivePostIntent } from "../domain/post-intent.js";
import { scoreCandidate } from "../domain/scoring.js";
import type { Taxonomy } from "../domain/taxonomy.js";

export interface MatchingServiceDeps {
  postsRepo: PostsRepository;
  imagesRepo: ImagesRepository;
  embeddingsRepo: EmbeddingsRepository;
  suggestionsRepo: SuggestionsRepository;
  taxonomy: Taxonomy;
  embeddingModel: string;
  embeddingDimensions: number;
  minSimilarity: number;
  minImageConfidence: number;
  matchTopK: number;
}

export function createMatchingService(deps: MatchingServiceDeps) {
  function currentThresholds(): MatchRunThresholds {
    return {
      minSimilarity: deps.minSimilarity,
      minImageConfidence: deps.minImageConfidence,
      topK: deps.matchTopK,
      embeddingModel: deps.embeddingModel,
      embeddingDimensions: deps.embeddingDimensions
    };
  }

  async function matchPostImages(tenantId: string, postId: string) {
    const post = await deps.postsRepo.getById(tenantId, postId);
    if (!post) {
      throw new AppError(404, "POST_NOT_FOUND", `Post ${postId} not found`);
    }

    const postEmbed = await deps.embeddingsRepo.getPostEmbedding(
      tenantId,
      post.id,
      deps.embeddingModel
    );
    if (!postEmbed) {
      throw new AppError(
        409,
        "POST_NOT_EMBEDDED",
        `Post ${postId} does not have an embedding for model ${deps.embeddingModel}`
      );
    }

    const postIntent = derivePostIntent(post, deps.taxonomy);
    const candidates = await deps.embeddingsRepo.findNearestTaggedImages({
      tenantId,
      model: deps.embeddingModel,
      dimensions: deps.embeddingDimensions,
      queryVector: postEmbed.vector,
      limit: deps.matchTopK
    });

    const evaluated = candidates.map((candidate, idx) => {
      const finalScore = scoreCandidate(candidate.similarity, candidate.confidence);
      const guard = evaluateCandidate({
        postIntent,
        image: {
          status: candidate.status,
          category: candidate.category,
          canonicalSubject: candidate.canonicalSubject,
          subject: candidate.subject,
          confidence: candidate.confidence
        },
        similarity: candidate.similarity,
        minSimilarity: deps.minSimilarity,
        minImageConfidence: deps.minImageConfidence,
        taxonomy: deps.taxonomy
      });
      return {
        candidate,
        rankOrder: idx + 1,
        finalScore,
        decision: guard.decision,
        reasons: guard.reasons
      };
    });

    const acceptedEvaluations = evaluated.filter((e) => e.decision === "accepted");
    const outcome = acceptedEvaluations.length > 0 ? "matched" : "no_confident_match";

    let noMatch: NoMatchInfo | null = null;
    if (outcome === "no_confident_match") {
      const best = evaluated[0] ?? null;
      const reasonText = best
        ? best.reasons.map((r) => r.message).join("; ")
        : "No tagged images with matching embeddings are available";
      noMatch = {
        code: "NO_CONFIDENT_MATCH",
        message: best
          ? `No confident match. Best candidate (${best.candidate.subject}): ${reasonText}.`
          : "No confident match. No tagged images with matching embeddings are available.",
        considered: evaluated.length,
        bestCandidate: best
          ? {
              imageId: best.candidate.imageId,
              fileName: best.candidate.fileName,
              subject: best.candidate.subject,
              similarity: best.candidate.similarity,
              confidence: best.candidate.confidence,
              reasons: best.reasons
            }
          : null
      };
    }

    const thresholds = currentThresholds();
    const { run, suggestions } = await deps.suggestionsRepo.createMatchRunWithSuggestions({
      tenantId,
      postId: post.id,
      mode: "ranked",
      outcome,
      thresholds,
      noMatch,
      suggestions: evaluated.map((e) => ({
        imageId: e.candidate.imageId,
        rankOrder: e.rankOrder,
        similarity: e.candidate.similarity,
        confidence: e.candidate.confidence,
        finalScore: e.finalScore,
        decision: e.decision,
        reasons: e.reasons
      }))
    });

    const acceptedSuggestions = suggestions
      .filter((s) => s.decision === "accepted")
      .sort((a, b) => a.rankOrder - b.rankOrder)
      .map((s) => {
        const match = evaluated.find((e) => e.candidate.imageId === s.imageId)!;
        return {
          suggestionId: s.id,
          rankOrder: s.rankOrder,
          similarity: s.similarity,
          confidence: s.confidence,
          finalScore: s.finalScore,
          decision: s.decision,
          reasons: s.reasons,
          image: {
            id: match.candidate.imageId,
            fileName: match.candidate.fileName,
            subject: match.candidate.subject,
            canonicalSubject: match.candidate.canonicalSubject,
            category: match.candidate.category,
            caption: match.candidate.caption
          }
        };
      });

    const rejectedCount = suggestions.length - acceptedSuggestions.length;
    return {
      runId: run.id,
      postId: post.id,
      outcome,
      intent: postIntent,
      thresholds,
      considered: evaluated.length,
      rejectedCount,
      suggestions: acceptedSuggestions,
      ...(noMatch ? { noMatch } : {})
    };
  }

  async function checkForcedCandidate(tenantId: string, postId: string, imageId: string) {
    const post = await deps.postsRepo.getById(tenantId, postId);
    if (!post) {
      throw new AppError(404, "POST_NOT_FOUND", `Post ${postId} not found`);
    }
    const image = await deps.imagesRepo.getById(tenantId, imageId);
    if (!image) {
      throw new AppError(404, "IMAGE_NOT_FOUND", `Image ${imageId} not found`);
    }

    const postEmbed = await deps.embeddingsRepo.getPostEmbedding(
      tenantId,
      post.id,
      deps.embeddingModel
    );
    if (!postEmbed) {
      throw new AppError(
        409,
        "POST_NOT_EMBEDDED",
        `Post ${postId} does not have an embedding for model ${deps.embeddingModel}`
      );
    }

    const candidate = await deps.embeddingsRepo.getCandidateWithSimilarity({
      tenantId,
      model: deps.embeddingModel,
      dimensions: deps.embeddingDimensions,
      queryVector: postEmbed.vector,
      imageId: image.id
    });
    if (!candidate) {
      throw new AppError(
        409,
        "IMAGE_NOT_EMBEDDED",
        `Image ${imageId} does not have an embedding for model ${deps.embeddingModel}`
      );
    }

    const postIntent = derivePostIntent(post, deps.taxonomy);
    const finalScore = scoreCandidate(candidate.similarity, candidate.confidence);
    const guard = evaluateCandidate({
      postIntent,
      image: {
        status: candidate.status,
        category: candidate.category,
        canonicalSubject: candidate.canonicalSubject,
        subject: candidate.subject,
        confidence: candidate.confidence
      },
      similarity: candidate.similarity,
      minSimilarity: deps.minSimilarity,
      minImageConfidence: deps.minImageConfidence,
      taxonomy: deps.taxonomy
    });

    const outcome = guard.decision === "accepted" ? "matched" : "no_confident_match";
    const thresholds = currentThresholds();
    const { run, suggestions } = await deps.suggestionsRepo.createMatchRunWithSuggestions({
      tenantId,
      postId: post.id,
      mode: "forced",
      outcome,
      thresholds,
      noMatch:
        guard.decision === "rejected"
          ? {
              code: "NO_CONFIDENT_MATCH",
              message: guard.reasons.map((r) => r.message).join("; "),
              considered: 1,
              bestCandidate: {
                imageId: candidate.imageId,
                fileName: candidate.fileName,
                subject: candidate.subject,
                similarity: candidate.similarity,
                confidence: candidate.confidence,
                reasons: guard.reasons
              }
            }
          : null,
      suggestions: [
        {
          imageId: candidate.imageId,
          rankOrder: 1,
          similarity: candidate.similarity,
          confidence: candidate.confidence,
          finalScore,
          decision: guard.decision,
          reasons: guard.reasons
        }
      ]
    });

    const suggestion = suggestions[0]!;
    return {
      runId: run.id,
      suggestionId: suggestion.id,
      decision: guard.decision,
      accepted: guard.decision === "accepted",
      imageId: candidate.imageId,
      fileName: candidate.fileName,
      subject: candidate.subject,
      similarity: candidate.similarity,
      confidence: candidate.confidence,
      finalScore,
      reasons: guard.reasons,
      message:
        guard.decision === "accepted"
          ? "Candidate cleared the mismatch guard."
          : guard.reasons.map((r) => r.message).join("; ")
    };
  }

  return { matchPostImages, checkForcedCandidate };
}
