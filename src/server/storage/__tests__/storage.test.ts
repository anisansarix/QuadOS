import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ValidationError } from "@/server/http/errors";
import { buildTenantStorageKey, LocalStorageProvider } from "@/server/storage";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "22222222-2222-4222-8222-222222222222";

describe("StorageProvider & tenant key isolation", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("prefixes keys strictly with orgs/<organizationId>/", () => {
    expect(buildTenantStorageKey(ORG_A, "invoices/inv-1/disp-1.pdf")).toBe(
      `orgs/${ORG_A}/invoices/inv-1/disp-1.pdf`,
    );
  });

  it("rejects path traversal, backslashes, absolute paths, null bytes, and invalid UUIDs", () => {
    expect(() => buildTenantStorageKey("not-a-uuid", "a.pdf")).toThrow(ValidationError);
    expect(() => buildTenantStorageKey(ORG_A, "../secret.pdf")).toThrow(ValidationError);
    expect(() => buildTenantStorageKey(ORG_A, "invoices/../../other.pdf")).toThrow(ValidationError);
    expect(() => buildTenantStorageKey(ORG_A, "invoices\\a.pdf")).toThrow(ValidationError);
    expect(() => buildTenantStorageKey(ORG_A, "/etc/passwd")).toThrow(ValidationError);
    expect(() => buildTenantStorageKey(ORG_A, "a\0b.pdf")).toThrow(ValidationError);
  });

  it("supports round-trip put/get/delete on LocalStorageProvider with tenant isolation", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "quados-storage-test-"));
    tempDirs.push(dir);
    const provider = new LocalStorageProvider(dir);
    const payload = Buffer.from("%PDF-1.7 test content");

    const stored = await provider.putObject({
      organizationId: ORG_A,
      relativeKey: "invoices/inv-1/disp-1.pdf",
      body: payload,
      contentType: "application/pdf",
    });

    expect(stored.provider).toBe("local");
    expect(stored.storageKey).toBe(`orgs/${ORG_A}/invoices/inv-1/disp-1.pdf`);

    const fetched = await provider.getObject({
      organizationId: ORG_A,
      relativeKey: "invoices/inv-1/disp-1.pdf",
    });
    expect(fetched.equals(payload)).toBe(true);

    // Org B cannot read Org A's object under the same relativeKey
    await expect(
      provider.getObject({
        organizationId: ORG_B,
        relativeKey: "invoices/inv-1/disp-1.pdf",
      }),
    ).rejects.toThrow();

    await provider.deleteObject({
      organizationId: ORG_A,
      relativeKey: "invoices/inv-1/disp-1.pdf",
    });
    await expect(
      provider.getObject({
        organizationId: ORG_A,
        relativeKey: "invoices/inv-1/disp-1.pdf",
      }),
    ).rejects.toThrow();
  });
});
