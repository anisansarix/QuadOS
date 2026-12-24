import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const db = getDb();
    await Promise.race([
      db.execute(sql`SELECT 1`),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("Database readiness timeout")), 2_000);
      }),
    ]);

    return NextResponse.json({ status: "ready", database: "ok" }, { status: 200 });
  } catch {
    return NextResponse.json({ status: "not_ready", database: "unavailable" }, { status: 503 });
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}
