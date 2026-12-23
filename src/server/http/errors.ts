export {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/server/auth/permissions";

export function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) {
    return undefined;
  }
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") {
    return record.code;
  }
  if (record.cause && typeof record.cause.code === "string") {
    return record.cause.code;
  }
  return undefined;
}
