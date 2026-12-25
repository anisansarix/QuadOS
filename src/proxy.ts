import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

import { buildContentSecurityPolicy } from "@/server/http/csp";

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

function resolveRequestId(request: NextRequest): string {
  const incoming = request.headers.get("x-request-id")?.trim();
  if (incoming && SAFE_REQUEST_ID_PATTERN.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function isHttpsRequest(request: NextRequest): boolean {
  return (
    process.env.APP_URL?.toLowerCase().startsWith("https://") === true ||
    process.env.BETTER_AUTH_URL?.toLowerCase().startsWith("https://") === true ||
    request.headers.get("x-forwarded-proto") === "https"
  );
}

/**
 * Next.js 16 proxy handling:
 * 1. Request-ID correlation (`x-request-id`) on `/app/*` and `/api/*`.
 * 2. Per-request cryptographic CSP nonce (`x-nonce` + `Content-Security-Policy`).
 * 3. Runtime `Strict-Transport-Security` header on HTTPS deployments.
 * 4. Optimistic session-cookie redirect strictly for `/app/*` pages
 *    (never redirecting `/api/*` so API handlers return clean JSON `401`).
 */
export function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request);
  const nonce = generateNonce();
  const isDev = process.env.NODE_ENV !== "production";
  const csp = buildContentSecurityPolicy({ nonce, isDev });
  const { pathname } = request.nextUrl;
  const shouldSetHsts = isHttpsRequest(request);

  if (pathname.startsWith("/app")) {
    const sessionCookie = getSessionCookie(request);
    if (!sessionCookie) {
      const signInUrl = new URL("/sign-in", request.url);
      const redirect = NextResponse.redirect(signInUrl);
      redirect.headers.set("x-request-id", requestId);
      redirect.headers.set("Content-Security-Policy", csp);
      if (shouldSetHsts) {
        redirect.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      }
      return redirect;
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("x-request-id", requestId);
  response.headers.set("Content-Security-Policy", csp);
  if (shouldSetHsts) {
    response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
