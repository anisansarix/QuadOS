import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

function resolveRequestId(request: NextRequest): string {
  const incoming = request.headers.get("x-request-id")?.trim();
  if (incoming && SAFE_REQUEST_ID_PATTERN.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

/**
 * Next.js 16 proxy handling:
 * 1. Request-ID correlation (`x-request-id`) on `/app/*` and `/api/*`.
 * 2. Optimistic session-cookie redirect strictly for `/app/*` pages
 *    (never redirecting `/api/*` so API handlers return clean JSON `401`).
 */
export function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request);
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/app")) {
    const sessionCookie = getSessionCookie(request);
    if (!sessionCookie) {
      const signInUrl = new URL("/sign-in", request.url);
      const redirect = NextResponse.redirect(signInUrl);
      redirect.headers.set("x-request-id", requestId);
      return redirect;
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", requestId);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: ["/app/:path*", "/api/:path*"],
};
