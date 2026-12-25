import { toNextJsHandler } from "better-auth/next-js";
import { NextResponse } from "next/server";

import { getAuth } from "@/server/auth";
import { getRequestId, handleApiError } from "@/server/http/api";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

const RATE_LIMITED_AUTH_PATHS = [
  "/sign-in/email",
  "/sign-up/email",
  "/request-password-reset",
  "/forget-password",
  "/reset-password",
  "/send-verification-email",
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
];

export async function GET(request: Request) {
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const pathname = new URL(request.url).pathname;

    if (RATE_LIMITED_AUTH_PATHS.some((suffix) => pathname.endsWith(suffix))) {
      enforceRateLimit(request, {
        bucket: "auth",
        limit: 30,
        windowMs: 60_000,
      });
    }

    if (process.env.AUTH_ALLOW_PUBLIC_SIGNUP === "false" && pathname.endsWith("/sign-up/email")) {
      return NextResponse.json(
        {
          error: {
            code: "PUBLIC_SIGNUP_DISABLED",
            message:
              "Public sign-up is disabled. Ask an organization administrator for an invitation link.",
          },
          requestId,
        },
        { status: 403 },
      );
    }

    return toNextJsHandler(getAuth()).POST(request);
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
