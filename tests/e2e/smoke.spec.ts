import { expect, test } from "@playwright/test";

test.describe("QuadOS Phase 2.3 standalone smoke suite", () => {
  test("1. GET / loads cleanly with zero console or page errors", async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    const response = await page.goto("/");
    expect(response).not.toBeNull();
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", {
        name: "Audit-safe ERP built for Indian B2B trading and services.",
      }),
    ).toBeVisible();
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("2. GET /api/health returns liveness payload", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { status?: string; app?: string; timestamp?: string };
    expect(body.status).toBe("ok");
    expect(body.app).toBe("QuadOS");
    expect(typeof body.timestamp).toBe("string");
  });

  test("3. GET /api/health/ready verifies quados_test without leaking secrets", async ({
    request,
  }) => {
    const response = await request.get("/api/health/ready");
    expect(response.status()).toBe(200);
    const rawText = await response.text();
    const body = JSON.parse(rawText) as { status?: string; database?: string };
    expect(body).toEqual({ status: "ready", database: "ok" });
    expect(rawText.toLowerCase()).not.toContain("postgres://");
    expect(rawText.toLowerCase()).not.toContain("postgresql://");
    expect(rawText.toLowerCase()).not.toContain("password");
  });

  test("4. GET / includes hardened security headers and /api/health returns x-request-id", async ({
    request,
  }) => {
    const response = await request.get("/");
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["permissions-policy"]).toContain("payment=()");
    expect(headers["x-dns-prefetch-control"]).toBe("off");
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    const scriptSrc = (headers["content-security-policy"] ?? "")
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("script-src "));
    expect(scriptSrc).toBeTruthy();
    expect(scriptSrc).toContain("'nonce-");
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");

    const healthRes = await request.get("/api/health", {
      headers: { "x-request-id": "smoke-req-123" },
    });
    expect(healthRes.status()).toBe(200);
    expect(healthRes.headers()["x-request-id"]).toBe("smoke-req-123");
  });

  test("5. GET /api/v1/sales/invoices/:id/pdf rejects unauthenticated access with 401", async ({
    request,
  }) => {
    const response = await request.get(
      "/api/v1/sales/invoices/00000000-0000-4000-8000-000000000000/pdf",
    );
    expect(response.status()).toBe(401);
    expect(response.headers()["x-request-id"]).toBeTruthy();
  });

  test("6. Non-existent route renders accessible custom 404 page", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const response = await page.goto("/this-page-does-not-exist-404");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to Dashboard" })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
