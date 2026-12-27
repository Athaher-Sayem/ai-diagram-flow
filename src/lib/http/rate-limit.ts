import { getKeyValueStore, type KeyValueStore } from "@/lib/cache";

export type RateLimitRule = {
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
};

export type RateLimitScope = "generate" | "followup";

export function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.trunc(parsed);
}

/** Per-scope limits; generous for people, protective for API spend. */
export function getRateLimitRule(
  scope: RateLimitScope,
  env: Record<string, string | undefined> = process.env,
): RateLimitRule {
  if (scope === "generate") {
    return {
      limit: positiveInt(env.RATE_LIMIT_GENERATE_MAX, 15),
      windowSeconds: positiveInt(env.RATE_LIMIT_GENERATE_WINDOW_SECONDS, 10 * 60),
    };
  }
  return {
    limit: positiveInt(env.RATE_LIMIT_FOLLOWUP_MAX, 30),
    windowSeconds: positiveInt(env.RATE_LIMIT_FOLLOWUP_WINDOW_SECONDS, 10 * 60),
  };
}

export function rateLimitKey(scope: RateLimitScope, identifier: string): string {
  return `tflow:v1:rl:${scope}:${identifier}`;
}

/**
 * Uses the client IP when the platform supplies one (cookies can be dropped),
 * otherwise the anonymous visitor id.
 */
export function rateLimitIdentity(request: Request, visitorId: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  const ip = firstHop || request.headers.get("x-real-ip")?.trim();
  return ip ? `ip:${ip}` : `visitor:${visitorId}`;
}

/** Fixed-window counter that fails open if the cache backend is unavailable. */
export async function checkRateLimit(
  store: KeyValueStore,
  key: string,
  rule: RateLimitRule,
): Promise<RateLimitResult> {
  try {
    const { count, ttlSeconds } = await store.increment(key, rule.windowSeconds);
    const allowed = count <= rule.limit;
    return {
      allowed,
      limit: rule.limit,
      remaining: Math.max(0, rule.limit - count),
      retryAfterSeconds: Math.max(1, ttlSeconds),
    };
  } catch (error) {
    console.error(
      "[rate-limit] counter store failed:",
      error instanceof Error ? error.name : "unknown",
    );
    return {
      allowed: true,
      limit: rule.limit,
      remaining: rule.limit,
      retryAfterSeconds: 0,
    };
  }
}

export function checkScopeRateLimit(
  scope: RateLimitScope,
  request: Request,
  visitorId: string,
  store: KeyValueStore = getKeyValueStore(),
): Promise<RateLimitResult> {
  const rule = getRateLimitRule(scope);
  return checkRateLimit(store, rateLimitKey(scope, rateLimitIdentity(request, visitorId)), rule);
}

export function rateLimitResponse(
  result: RateLimitResult,
  extraHeaders: Record<string, string> = {},
): Response {
  const minutes = Math.max(1, Math.ceil(result.retryAfterSeconds / 60));
  const message =
    minutes === 1
      ? "Too many requests in a short time. Please wait about a minute and try again."
      : `Too many requests in a short time. Please wait about ${minutes} minutes and try again.`;
  return Response.json(
    {
      error: {
        code: "rate_limited",
        message,
        retryAfterSeconds: result.retryAfterSeconds,
      },
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "Cache-Control": "no-store",
        ...extraHeaders,
      },
    },
  );
}
