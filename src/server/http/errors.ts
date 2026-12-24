import { AppError } from "@/server/auth/permissions";

export {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/server/auth/permissions";

export class RateLimitError extends AppError {
  readonly retryAfterSeconds: number;
  readonly limit: number;
  readonly remaining: number;
  readonly resetAtMs: number;

  constructor(options: {
    message?: string;
    retryAfterSeconds: number;
    limit: number;
    remaining?: number;
    resetAtMs: number;
  }) {
    super(
      "RATE_LIMIT_EXCEEDED",
      options.message ?? "Too many requests. Please try again shortly.",
      429,
      { retryAfterSeconds: options.retryAfterSeconds },
    );
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.limit = options.limit;
    this.remaining = options.remaining ?? 0;
    this.resetAtMs = options.resetAtMs;
  }
}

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
