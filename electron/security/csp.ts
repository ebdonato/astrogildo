/**
 * Builds the Content-Security-Policy header value for Renderer responses.
 */
export function buildCspHeader(isDev: boolean): string {
  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-inline' http://localhost:5173"
    : "script-src 'self'";
  const connectSrc = isDev
    ? "connect-src 'self' http://localhost:5173 ws://localhost:5173"
    : "connect-src 'self'";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: app-asset:",
    "font-src 'self' data:",
    connectSrc,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}
