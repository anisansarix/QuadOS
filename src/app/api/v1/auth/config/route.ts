import { enforceRateLimit } from "@/server/http/rate-limit";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    enforceRateLimit(request, { bucket: "public", limit: 60, windowMs: 60_000 });
  } catch {
    return NextResponse.json(
      { error: { code: "RATE_LIMIT_EXCEEDED", message: "Too many requests" } },
      { status: 429 },
    );
  }
  return NextResponse.json(
    {
      data: {
        allowPublicSignup: process.env.AUTH_ALLOW_PUBLIC_SIGNUP !== "false",
        requireEmailVerification: process.env.AUTH_REQUIRE_EMAIL_VERIFICATION === "true",
      },
    },
    {
      headers: {
        "Cache-Control": "private, no-store",
      },
    },
  );
}
