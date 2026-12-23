export const PERMISSIONS = [
  // Platform & Tenancy
  "organization:read",
  "organization:update",
  "company:read",
  "company:create",
  "company:update",
  "branch:read",
  "branch:create",
  "branch:update",
  "warehouse:read",
  "warehouse:create",
  "warehouse:update",
  "member:read",
  "member:manage",
  "role:read",
  "role:manage",
  "audit:read",
  // Reserved MVP ERP domain permissions
  "party:read",
  "party:write",
  "item:read",
  "item:write",
  "sales:read",
  "sales:write",
  "sales:post",
  "purchase:read",
  "purchase:write",
  "purchase:post",
  "inventory:read",
  "inventory:write",
  "accounting:read",
  "accounting:write",
  "accounting:post",
  "report:read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const PERMISSION_SET = new Set<string>(PERMISSIONS);

export function isValidPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

export interface SystemRoleDefinition {
  slug: "owner" | "admin" | "accountant" | "sales" | "inventory" | "viewer";
  name: string;
  permissions: readonly Permission[];
}

export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    slug: "owner",
    name: "Owner",
    permissions: PERMISSIONS,
  },
  {
    slug: "admin",
    name: "Admin",
    permissions: PERMISSIONS.filter((p) => p !== "organization:update"),
  },
  {
    slug: "accountant",
    name: "Accountant",
    permissions: [
      "organization:read",
      "company:read",
      "branch:read",
      "warehouse:read",
      "audit:read",
      "party:read",
      "party:write",
      "item:read",
      "sales:read",
      "sales:write",
      "sales:post",
      "purchase:read",
      "purchase:write",
      "purchase:post",
      "inventory:read",
      "accounting:read",
      "accounting:write",
      "accounting:post",
      "report:read",
    ],
  },
  {
    slug: "sales",
    name: "Sales",
    permissions: [
      "organization:read",
      "company:read",
      "branch:read",
      "warehouse:read",
      "party:read",
      "party:write",
      "item:read",
      "sales:read",
      "sales:write",
      "inventory:read",
      "report:read",
    ],
  },
  {
    slug: "inventory",
    name: "Inventory",
    permissions: [
      "organization:read",
      "company:read",
      "branch:read",
      "warehouse:read",
      "item:read",
      "item:write",
      "purchase:read",
      "inventory:read",
      "inventory:write",
      "report:read",
    ],
  },
  {
    slug: "viewer",
    name: "Viewer",
    permissions: [
      "organization:read",
      "company:read",
      "branch:read",
      "warehouse:read",
      "party:read",
      "item:read",
      "sales:read",
      "purchase:read",
      "inventory:read",
      "accounting:read",
      "report:read",
    ],
  },
];

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(code: string, message: string, statusCode: number, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Validation failed", details?: unknown) {
    super("VALIDATION_ERROR", message, 400, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required") {
    super("UNAUTHENTICATED", message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action") {
    super("FORBIDDEN", message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super("NOT_FOUND", message, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource conflict", details?: unknown) {
    super("CONFLICT", message, 409, details);
  }
}

export interface AuthorizationSubject {
  permissions: readonly string[];
}

/**
 * Fail-closed RBAC guard. Throws `ForbiddenError` if the subject lacks
 * the requested permission or if the permission string is unknown.
 */
export function authorize(
  subject: AuthorizationSubject | null | undefined,
  permission: Permission,
): void {
  if (!subject || !isValidPermission(permission)) {
    throw new ForbiddenError();
  }
  if (!subject.permissions.includes(permission)) {
    throw new ForbiddenError(`Missing required permission: ${permission}`);
  }
}
