export type JobStage = "tag_image" | "embed_image" | "embed_post";
export type JobStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "flagged"
  | "failed"
  | "dead"
  | "skipped";
export type BatchKind = "image_ingest" | "post_embed";
export type BatchStatus =
  | "queued"
  | "running"
  | "completed"
  | "completed_with_failures"
  | "failed";

export interface JobItem {
  id: string;
  batchRunId: string;
  tenantId: string;
  stage: JobStage;
  imageId: string | null;
  postId: string | null;
  dependsOnItemId: string | null;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAfter: Date;
  lockedBy: string | null;
  lockedAt: Date | null;
  lastError: string | null;
}

export interface BatchCounts {
  queued: number;
  running: number;
  succeeded: number;
  flagged: number;
  failed: number;
  dead: number;
  skipped: number;
}

export interface BatchSummary {
  id: string;
  tenantId: string;
  kind: BatchKind;
  status: BatchStatus;
  total: number;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  deduplicated?: boolean;
}

export interface BatchDetail extends BatchSummary {
  counts: BatchCounts;
  items: JobItem[];
}

export interface EnqueueImageIngestResult {
  batch: BatchSummary;
  created: boolean;
}

export interface JobsRepository {
  enqueueImageIngestBatch(
    tenantId: string,
    imageIds: string[],
    maxAttempts: number
  ): Promise<EnqueueImageIngestResult>;
  enqueuePostEmbedJob(
    tenantId: string,
    postId: string,
    maxAttempts: number
  ): Promise<BatchSummary>;
  getBatchDetail(tenantId: string, batchRunId: string): Promise<BatchDetail | null>;
  getLatestPostEmbedItem(tenantId: string, postId: string): Promise<JobItem | null>;
  claimNextItem(workerId: string, now?: Date): Promise<JobItem | null>;
  markSucceeded(itemId: string): Promise<void>;
  markFlaggedAndSkipDependents(itemId: string, reason: string): Promise<void>;
  markDeadAndSkipDependents(itemId: string, errorCode: string): Promise<JobItem>;
  scheduleRetry(itemId: string, runAfter: Date, errorCode: string): Promise<void>;
  reclaimStaleLeases(leaseSeconds: number, now?: Date): Promise<number>;
  recomputeBatchStatus(batchRunId: string): Promise<BatchStatus>;
}

export const MAX_RETRY_DELAY_MS = 30_000;

export function computeRetryDelayMs(attempt: number, baseMs: number): number {
  const safeAttempt = Math.max(1, attempt);
  const raw = baseMs * Math.pow(4, safeAttempt - 1);
  return Math.min(MAX_RETRY_DELAY_MS, Math.round(raw));
}
