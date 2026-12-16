import { randomUUID } from "node:crypto";

export const VISITOR_COOKIE = "tflow_visitor";
export const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** Reads one cookie value from a Cookie header without decoding errors leaking. */
export function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export type VisitorIdentity = {
  visitorId: string;
  isNew: boolean;
};

/** Reads the visitor cookie or mints a new anonymous visitor id. */
export function resolveVisitor(request: Request): VisitorIdentity {
  const existing = readCookie(request.headers.get("cookie"), VISITOR_COOKIE);
  if (existing && UUID_PATTERN.test(existing)) {
    return { visitorId: existing.toLowerCase(), isNew: false };
  }
  return { visitorId: randomUUID(), isNew: true };
}

export function visitorCookieHeader(request: Request, visitorId: string): string {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const secure =
    forwardedProto === "https" ||
    request.url.startsWith("https://") ||
    process.env.NODE_ENV === "production";
  return [
    `${VISITOR_COOKIE}=${visitorId}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${VISITOR_COOKIE_MAX_AGE}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}
