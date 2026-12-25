import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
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
