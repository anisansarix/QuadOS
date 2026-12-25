import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { z } from "zod";

import { logger } from "@/lib/logger";
import { AppError, RateLimitError, ValidationError } from "@/server/http/errors";
import { sendOperationalAlert } from "@/server/monitoring/alerts";

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export function getRequestId(request?: Request): string {
  const headerId = request?.headers.get("x-request-id")?.trim();
  return headerId && SAFE_REQUEST_ID_PATTERN.test(headerId) ? headerId : crypto.randomUUID();
}

export function jsonOk<T>(data: T, requestId: string, init?: ResponseInit): NextResponse {
  const response = NextResponse.json({ data, requestId }, init);
  response.headers.set("x-request-id", requestId);
  return response;
}

export function jsonCreated<T>(data: T, requestId: string, init?: ResponseInit): NextResponse {
  const response = NextResponse.json({ data, requestId }, { ...init, status: init?.status ?? 201 });
  response.headers.set("x-request-id", requestId);
  return response;
}

export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError("Invalid request payload", parsed.error.flatten());
  }
  return parsed.data;
}

export function parseQuery<T extends z.ZodType>(request: Request, schema: T): z.infer<T> {
  const url = new URL(request.url);
  const raw: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    raw[key] = value;
  });

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError("Invalid query parameters", parsed.error.flatten());
  }
  return parsed.data;
}

export function handleApiError(err: unknown, requestId: string): NextResponse {
  if (err instanceof RateLimitError) {
    const response = NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
        requestId,
      },
      { status: 429 },
    );
    response.headers.set("x-request-id", requestId);
    response.headers.set("Retry-After", String(err.retryAfterSeconds));
    response.headers.set("X-RateLimit-Limit", String(err.limit));
    response.headers.set("X-RateLimit-Remaining", String(err.remaining));
    response.headers.set("X-RateLimit-Reset", String(Math.ceil(err.resetAtMs / 1000)));
    return response;
  }

  if (err instanceof AppError) {
    const response = NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
        requestId,
      },
      { status: err.statusCode },
    );
    response.headers.set("x-request-id", requestId);
    return response;
  }

  logger.error(
    {
      requestId,
      err,
      errName: err instanceof Error ? err.name : "UnknownError",
      status: 500,
    },
    "Unhandled API error",
  );

  void sendOperationalAlert({
    severity: "error",
    category: "api_500",
    title: err instanceof Error ? err.name : "UnhandledAPIError",
    message: "An unhandled internal server error occurred. Inspect server logs with requestId.",
    requestId,
  });

  const response = NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
      },
      requestId,
    },
    { status: 500 },
  );
  response.headers.set("x-request-id", requestId);
  return response;
}
