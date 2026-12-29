import type { PostIntent } from "./post-intent.js";
import { describeSubjects, getSubjectBySlug, type Taxonomy } from "./taxonomy.js";

export type GuardReasonCode =
  | "LOW_IMAGE_CONFIDENCE"
  | "UNKNOWN_SUBJECT"
  | "CATEGORY_MISMATCH"
  | "SUBJECT_MISMATCH"
  | "SIMILARITY_BELOW_THRESHOLD";

export interface GuardReason {
  code: GuardReasonCode;
  message: string;
}

export interface GuardCandidateInput {
  postIntent: PostIntent;
  image: {
    status: string;
    category: string;
    canonicalSubject: string | null;
    subject: string;
    confidence: number;
  };
  similarity: number;
  minSimilarity: number;
  minImageConfidence: number;
  taxonomy: Taxonomy;
}

export interface GuardDecision {
  decision: "accepted" | "rejected";
  reasons: GuardReason[];
}

export function evaluateCandidate(input: GuardCandidateInput): GuardDecision {
  const reasons: GuardReason[] = [];
  const { postIntent, image, similarity, minSimilarity, minImageConfidence, taxonomy } = input;

  if (image.status !== "tagged" || image.confidence < minImageConfidence) {
    reasons.push({
      code: "LOW_IMAGE_CONFIDENCE",
      message: `Image classification confidence ${image.confidence} is below threshold ${minImageConfidence}`
    });
  }

  if (!image.canonicalSubject) {
    reasons.push({
      code: "UNKNOWN_SUBJECT",
      message: `Detected subject "${image.subject.trim()}" is not in the taxonomy`
    });
  }

  const imageCategory = image.category.trim().toLowerCase();
  if (imageCategory !== postIntent.category) {
    reasons.push({
      code: "CATEGORY_MISMATCH",
      message: `Category mismatch: expected ${postIntent.category}, detected ${imageCategory}`
    });
  }

  if (
    postIntent.expectedSubjects.length > 0 &&
    image.canonicalSubject !== null &&
    !postIntent.expectedSubjects.includes(image.canonicalSubject)
  ) {
    const expectedLabel = describeSubjects(postIntent.expectedSubjects, taxonomy);
    const candidateLabel =
      getSubjectBySlug(image.canonicalSubject, taxonomy)?.label ??
      image.canonicalSubject.replace(/_/g, " ");
    const prefix =
      postIntent.category === "animals" ? "Animal category mismatch" : "Category mismatch";
    reasons.push({
      code: "SUBJECT_MISMATCH",
      message: `${prefix}: expected ${expectedLabel}, detected ${candidateLabel}`
    });
  }

  if (similarity < minSimilarity) {
    reasons.push({
      code: "SIMILARITY_BELOW_THRESHOLD",
      message: `Semantic similarity ${similarity} is below threshold ${minSimilarity}`
    });
  }

  return {
    decision: reasons.length === 0 ? "accepted" : "rejected",
    reasons
  };
}
