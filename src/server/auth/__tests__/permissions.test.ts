import { describe, expect, it } from "vitest";

import {
  authorize,
  ForbiddenError,
  PERMISSIONS,
  SYSTEM_ROLES,
  type Permission,
} from "@/server/auth/permissions";

function roleBySlug(slug: string) {
  const role = SYSTEM_ROLES.find((r) => r.slug === slug);
  if (!role) throw new Error(`Missing system role: ${slug}`);
  return role;
}

describe("RBAC permissions and fail-closed authorize() guard", () => {
  it("grants owner every defined permission", () => {
    const owner = roleBySlug("owner");
    for (const permission of PERMISSIONS) {
      expect(() => authorize(owner, permission)).not.toThrow();
    }
  });

  it("denies viewer all write, post, manage, and audit permissions", () => {
    const viewer = roleBySlug("viewer");
    expect(() => authorize(viewer, "sales:read")).not.toThrow();
    expect(() => authorize(viewer, "report:read")).not.toThrow();
    expect(() => authorize(viewer, "sales:write")).toThrow(ForbiddenError);
    expect(() => authorize(viewer, "sales:post")).toThrow(ForbiddenError);
    expect(() => authorize(viewer, "company:create")).toThrow(ForbiddenError);
    expect(() => authorize(viewer, "member:manage")).toThrow(ForbiddenError);
    expect(() => authorize(viewer, "audit:read")).toThrow(ForbiddenError);
  });

  it("keeps admin below owner on organization:update", () => {
    const admin = roleBySlug("admin");
    expect(() => authorize(admin, "member:manage")).not.toThrow();
    expect(() => authorize(admin, "organization:update")).toThrow(ForbiddenError);
  });

  it("fails closed on null subject, missing permission, or unknown permission string", () => {
    expect(() => authorize(null, "company:read")).toThrow(ForbiddenError);
    expect(() => authorize(undefined, "company:read")).toThrow(ForbiddenError);
    expect(() => authorize({ permissions: [] }, "company:read")).toThrow(ForbiddenError);
    expect(() => authorize(roleBySlug("owner"), "nonexistent:action" as Permission)).toThrow(
      ForbiddenError,
    );
  });
});
