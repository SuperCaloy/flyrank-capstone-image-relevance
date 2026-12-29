import type { NextFunction, Request, Response } from "express";
import { AppError } from "../domain/errors.js";

export const DEFAULT_TENANT_ID = "default";
const TENANT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function resolveTenantId(headerValue: string | string[] | undefined): string {
  if (headerValue === undefined) {
    return DEFAULT_TENANT_ID;
  }
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_TENANT_ID;
  }
  const normalized = raw.trim().toLowerCase();
  if (!TENANT_ID_PATTERN.test(normalized)) {
    throw new AppError(
      400,
      "INVALID_TENANT_ID",
      "X-Tenant-Id must be 1 to 64 lowercase alphanumeric, underscore, or hyphen characters"
    );
  }
  return normalized;
}

export function getTenantId(req: Request): string {
  return (req as Request & { tenantId?: string }).tenantId ?? DEFAULT_TENANT_ID;
}

export function tenantMiddleware(req: Request, _res: Response, next: NextFunction): void {
  try {
    (req as Request & { tenantId?: string }).tenantId = resolveTenantId(req.headers["x-tenant-id"]);
    next();
  } catch (err) {
    next(err);
  }
}
