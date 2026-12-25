import { describe, expect, it } from "vitest";

import { buildPaginatedResult, decodeCursor, encodeCursor } from "@/lib/pagination";
import { ValidationError } from "@/server/http/errors";

describe("cursor pagination helpers", () => {
  it("round-trips encoded cursors cleanly", () => {
    const encoded = encodeCursor({
      invoiceDate: "2026-05-10",
      createdAt: "2026-05-10T08:00:00.000Z",
      id: "11111111-1111-4111-8111-111111111111",
    });
    expect(decodeCursor(encoded)).toEqual({
      invoiceDate: "2026-05-10",
      createdAt: "2026-05-10T08:00:00.000Z",
      id: "11111111-1111-4111-8111-111111111111",
    });
  });

  it("rejects malformed or non-string-map cursors with ValidationError", () => {
    expect(() => decodeCursor("not-valid-base64-json!!!")).toThrow(ValidationError);
    expect(() => decodeCursor(Buffer.from('{"id":123}', "utf8").toString("base64url"))).toThrow(
      ValidationError,
    );
    expect(() => decodeCursor(Buffer.from("[]", "utf8").toString("base64url"))).toThrow(
      ValidationError,
    );
  });

  it("computes hasMore and nextCursor from limit + 1 fetch", () => {
    const rows = [
      { id: "1", name: "A" },
      { id: "2", name: "B" },
      { id: "3", name: "C" },
    ];
    const page1 = buildPaginatedResult(rows, 2, (r) => ({ id: r.id, name: r.name }));
    expect(page1.items).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBeTruthy();

    const page2 = buildPaginatedResult(rows.slice(2), 2, (r) => ({ id: r.id, name: r.name }));
    expect(page2.items).toHaveLength(1);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();
  });
});
