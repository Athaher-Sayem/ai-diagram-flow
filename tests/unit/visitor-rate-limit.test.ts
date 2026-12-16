// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MemoryKeyValueStore, type KeyValueStore } from "@/lib/cache";
import {
  checkRateLimit,
  checkScopeRateLimit,
  getRateLimitRule,
  rateLimitIdentity,
  rateLimitKey,
  rateLimitResponse,
} from "@/lib/http/rate-limit";
import {
  readCookie,
  resolveVisitor,
  VISITOR_COOKIE,
  visitorCookieHeader,
} from "@/lib/lessons/visitor";
import { formatRelativeTime } from "@/lib/client/time";

const VISITOR_ID = "11111111-1111-4111-8111-111111111111";

function makeRequest(headers: Record<string, string> = {}, url = "http://localhost/api/lessons") {
  return new Request(url, { method: "POST", headers });
}

describe("visitor cookie helpers", () => {
  it("reads cookie values and tolerates malformed encoding", () => {
    expect(readCookie(null, "a")).toBeNull();
    expect(readCookie("a=1; b=two%20words; c", "b")).toBe("two words");
    expect(readCookie("a=1; b=two%20words", "b")).toBe("two words");
    expect(readCookie("a=1; bad=%E0%A4%A", "bad")).toBe("%E0%A4%A");
    expect(readCookie("a=1; b=2", "c")).toBeNull();
  });

  it("reuses a valid visitor uuid and mints a new one otherwise", () => {
    const existing = resolveVisitor(makeRequest({ cookie: `${VISITOR_COOKIE}=${VISITOR_ID.toUpperCase()}` }));
    expect(existing).toEqual({ visitorId: VISITOR_ID, isNew: false });

    const invalid = resolveVisitor(makeRequest({ cookie: `${VISITOR_COOKIE}=not-a-uuid` }));
    expect(invalid.isNew).toBe(true);
    expect(invalid.visitorId).toMatch(/^[0-9a-f-]{36}$/);

    expect(resolveVisitor(makeRequest()).isNew).toBe(true);
  });

  it("marks the cookie HttpOnly, SameSite=Lax and Secure only for https", () => {
    const plain = visitorCookieHeader(makeRequest(), VISITOR_ID);
    expect(plain).toContain(`${VISITOR_COOKIE}=${VISITOR_ID}`);
    expect(plain).toContain("HttpOnly");
    expect(plain).toContain("SameSite=Lax");
    expect(plain).toContain("Max-Age=");
    expect(plain).not.toContain("Secure");

    const proxied = visitorCookieHeader(makeRequest({ "x-forwarded-proto": "https" }), VISITOR_ID);
    expect(proxied).toContain("Secure");

    const direct = visitorCookieHeader(makeRequest({}, "https://example.com/api/history"), VISITOR_ID);
    expect(direct).toContain("Secure");
  });
});

describe("rate limiting", () => {
  it("uses env overrides and falls back to generous defaults", () => {
    expect(getRateLimitRule("generate", {})).toEqual({ limit: 15, windowSeconds: 600 });
    expect(getRateLimitRule("followup", {})).toEqual({ limit: 30, windowSeconds: 600 });
    expect(
      getRateLimitRule("generate", {
        RATE_LIMIT_GENERATE_MAX: "3",
        RATE_LIMIT_GENERATE_WINDOW_SECONDS: "30",
      }),
    ).toEqual({ limit: 3, windowSeconds: 30 });
    expect(
      getRateLimitRule("followup", {
        RATE_LIMIT_FOLLOWUP_MAX: "not-a-number",
        RATE_LIMIT_FOLLOWUP_WINDOW_SECONDS: "0",
      }),
    ).toEqual({ limit: 30, windowSeconds: 600 });
  });

  it("prefers the client IP header over the visitor id", () => {
    expect(
      rateLimitIdentity(makeRequest({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }), VISITOR_ID),
    ).toBe("ip:203.0.113.9");
    expect(rateLimitIdentity(makeRequest({ "x-real-ip": "198.51.100.4" }), VISITOR_ID)).toBe(
      "ip:198.51.100.4",
    );
    expect(rateLimitIdentity(makeRequest(), VISITOR_ID)).toBe(`visitor:${VISITOR_ID}`);
  });

  it("blocks requests beyond the limit and reports when to retry", async () => {
    const store = new MemoryKeyValueStore();
    const rule = { limit: 2, windowSeconds: 120 };
    expect(await checkRateLimit(store, "k", rule)).toEqual({
      allowed: true,
      limit: 2,
      remaining: 1,
      retryAfterSeconds: 120,
    });
    expect((await checkRateLimit(store, "k", rule)).allowed).toBe(true);
    const blocked = await checkRateLimit(store, "k", rule);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("fails open when the counter store throws", async () => {
    const failing: KeyValueStore = {
      name: "failing",
      get: async () => null,
      set: async () => undefined,
      increment: async () => {
        throw new Error("redis down");
      },
    };
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const result = await checkRateLimit(failing, "k", { limit: 1, windowSeconds: 60 });
      expect(result).toMatchObject({ allowed: true, remaining: 1 });
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("counts separately for generate and follow-up scopes and builds a 429 response", async () => {
    const store = new MemoryKeyValueStore();
    const request = makeRequest({ "x-forwarded-for": "203.0.113.9" });
    const envBackup = {
      generate: process.env.RATE_LIMIT_GENERATE_MAX,
      followup: process.env.RATE_LIMIT_FOLLOWUP_MAX,
    };
    process.env.RATE_LIMIT_GENERATE_MAX = "1";
    process.env.RATE_LIMIT_FOLLOWUP_MAX = "1";
    try {
      expect((await checkScopeRateLimit("generate", request, VISITOR_ID, store)).allowed).toBe(true);
      expect((await checkScopeRateLimit("generate", request, VISITOR_ID, store)).allowed).toBe(false);
      expect((await checkScopeRateLimit("followup", request, VISITOR_ID, store)).allowed).toBe(true);
      expect(rateLimitKey("generate", "id")).toBe("tflow:v1:rl:generate:id");
    } finally {
      if (envBackup.generate === undefined) delete process.env.RATE_LIMIT_GENERATE_MAX;
      else process.env.RATE_LIMIT_GENERATE_MAX = envBackup.generate;
      if (envBackup.followup === undefined) delete process.env.RATE_LIMIT_FOLLOWUP_MAX;
      else process.env.RATE_LIMIT_FOLLOWUP_MAX = envBackup.followup;
    }

    const oneMinute = rateLimitResponse(
      { allowed: false, limit: 1, remaining: 0, retryAfterSeconds: 30 },
      { "Set-Cookie": "x=1" },
    );
    expect(oneMinute.status).toBe(429);
    expect(oneMinute.headers.get("Retry-After")).toBe("30");
    expect(oneMinute.headers.get("Set-Cookie")).toBe("x=1");
    const shortBody = (await oneMinute.json()) as {
      error: { code: string; message: string; retryAfterSeconds: number };
    };
    expect(shortBody.error.code).toBe("rate_limited");
    expect(shortBody.error.message).toMatch(/about a minute/);
    expect(shortBody.error.retryAfterSeconds).toBe(30);

    const fiveMinutes = await rateLimitResponse({
      allowed: false,
      limit: 1,
      remaining: 0,
      retryAfterSeconds: 290,
    }).json() as { error: { message: string } };
    expect(fiveMinutes.error.message).toMatch(/about 5 minutes/);
  });
});

describe("formatRelativeTime", () => {
  const now = Date.parse("2026-01-10T12:00:00.000Z");

  it("formats recent and older timestamps", () => {
    expect(formatRelativeTime("not-a-date", now)).toBe("");
    expect(formatRelativeTime("2026-01-10T11:59:40.000Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-01-10T15:00:00.000Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-01-10T11:55:00.000Z", now)).toBe("5 min ago");
    expect(formatRelativeTime("2026-01-10T10:00:00.000Z", now)).toBe("2 h ago");
    expect(formatRelativeTime("2026-01-09T11:00:00.000Z", now)).toBe("Yesterday");
    expect(formatRelativeTime("2026-01-07T12:00:00.000Z", now)).toBe("3 days ago");
    expect(formatRelativeTime("2026-01-01T12:00:00.000Z", now)).toBe("Jan 1");
  });
});
