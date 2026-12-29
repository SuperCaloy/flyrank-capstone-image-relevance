import type { ImagesRepository } from "../data/images-repo.js";
import type { TenantsRepository } from "../data/tenants-repo.js";
import { AppError } from "../domain/errors.js";
import type { BatchDetail, JobsRepository } from "../jobs/queue.js";

export interface BatchServiceDeps {
  tenantsRepo: TenantsRepository;
  imagesRepo: ImagesRepository;
  jobsRepo: JobsRepository;
  maxTagAttempts: number;
}

export function createBatchService(deps: BatchServiceDeps) {
  async function enqueueImageBatch(tenantId: string, imageIds?: string[]) {
    await deps.tenantsRepo.ensureTenant(tenantId);
    const { ids, missingIds } = await deps.imagesRepo.selectIdsForBatch(tenantId, imageIds);
    if (missingIds.length > 0) {
      throw new AppError(400, "UNKNOWN_IMAGE_ID", "One or more requested image IDs were not found", {
        missingIds
      });
    }

    const result = await deps.jobsRepo.enqueueImageIngestBatch(tenantId, ids, deps.maxTagAttempts);
    return {
      statusCode: result.created ? 202 : 200,
      body: {
        batchRunId: result.batch.id,
        status: result.batch.status,
        total: result.batch.total,
        ...(result.created ? {} : { deduplicated: true })
      }
    };
  }

  async function getBatchStatus(tenantId: string, batchRunId: string): Promise<BatchDetail> {
    const detail = await deps.jobsRepo.getBatchDetail(tenantId, batchRunId);
    if (!detail) {
      throw new AppError(404, "BATCH_NOT_FOUND", `Batch run ${batchRunId} not found`);
    }
    return detail;
  }

  return { enqueueImageBatch, getBatchStatus };
}
