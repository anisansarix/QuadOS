export function buildContentSecurityPolicy(options: { nonce: string; isDev: boolean }): string {
  const scriptSrc = options.isDev
    ? `script-src 'self' 'nonce-${options.nonce}' 'unsafe-eval' http://localhost:8400`
    : `script-src 'self' 'nonce-${options.nonce}' 'strict-dynamic'`;
  const connectSrc = options.isDev
    ? "connect-src 'self' http://localhost:8400 ws://localhost:3000 ws://127.0.0.1:3000"
    : "connect-src 'self'";

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    scriptSrc,
    connectSrc,
  ].join("; ");
}
