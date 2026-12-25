import { z } from "zod";

import { ValidationError } from "@/server/http/errors";

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().trim().min(1).max(512).optional(),
  search: z.string().trim().max(120).optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

const cursorPayloadSchema = z.record(z.string(), z.string());

export function encodeCursor(payload: Record<string, string>): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(raw: string): Record<string, string> {
  try {
    const json = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as unknown;
    const result = cursorPayloadSchema.safeParse(parsed);
    if (!result.success) {
      throw new ValidationError("INVALID_CURSOR: Pagination cursor is malformed");
    }
    return result.data;
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError("INVALID_CURSOR: Pagination cursor is malformed");
  }
}

export function buildPaginatedResult<T>(
  rows: T[],
  limit: number,
  makeCursor: (lastItem: T) => Record<string, string>,
): PaginatedResult<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? encodeCursor(makeCursor(last)) : null;
  return { items, nextCursor, hasMore, limit };
}
