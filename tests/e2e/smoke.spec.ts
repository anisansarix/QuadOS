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
    await expect(page.getByRole("heading", { name: "QuadOS" })).toBeVisible();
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

  test("4. GET / includes baseline security headers", async ({ request }) => {
    const response = await request.get("/");
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  });

  test("5. GET /api/v1/sales/invoices/:id/pdf rejects unauthenticated access with 401", async ({
    request,
  }) => {
    const response = await request.get(
      "/api/v1/sales/invoices/00000000-0000-4000-8000-000000000000/pdf",
    );
    expect(response.status()).toBe(401);
  });
});
