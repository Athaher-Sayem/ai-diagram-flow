// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPENCODE_BASE_URL,
  DEFAULT_OPENCODE_MODEL,
  getChatCompletionsUrl,
  getOpenCodeConfig,
} from "@/lib/ai/config";
import { LlmProviderError } from "@/lib/ai/provider";
import { OpenCodeGoProvider } from "@/lib/ai/opencode";

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

describe("OpenCode Go configuration", () => {
  it("uses the official Go base URL and the chosen default model", () => {
    expect(DEFAULT_OPENCODE_BASE_URL).toBe("https://opencode.ai/inference/go");
    expect(DEFAULT_OPENCODE_MODEL).toBe("deepseek-v4.1-flash");
    expect(getChatCompletionsUrl("https://opencode.ai/inference/go")).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions",
    );
    expect(getChatCompletionsUrl("https://example.test/go///")).toBe(
      "https://example.test/go/openai/v1/chat/completions",
    );
  });

  it("reads the server-only key from env and never requires it at module load", () => {
    expect(getOpenCodeConfig({})).toBeNull();

    const fromPrimary = getOpenCodeConfig({
      OPENCODE_API_KEY: "  primary-key  ",
      OPENCODE_API: "fallback-key",
    });
    expect(fromPrimary?.apiKey).toBe("primary-key");
    expect(fromPrimary?.model).toBe("deepseek-v4.1-flash");
    expect(fromPrimary?.baseUrl).toBe("https://opencode.ai/inference/go");
    expect(fromPrimary?.userAgent).toContain("theater-mode-learning/");

    const fromFallback = getOpenCodeConfig({ OPENCODE_API: "fallback-key" });
    expect(fromFallback?.apiKey).toBe("fallback-key");

    const custom = getOpenCodeConfig({
      OPENCODE_API_KEY: "key",
      OPENCODE_MODEL: "custom-model",
      OPENCODE_BASE_URL: "https://example.test/go/",
      OPENCODE_USER_AGENT: "my-agent/2.0",
    });
    expect(custom?.model).toBe("custom-model");
    expect(custom?.baseUrl).toBe("https://example.test/go");
    expect(custom?.userAgent).toBe("my-agent/2.0");
  });
});

describe("OpenCodeGoProvider", () => {
  const config = {
    apiKey: "test-secret-key",
    model: "deepseek-v4.1-flash",
    baseUrl: "https://opencode.ai/inference/go",
    userAgent: "theater-mode-learning/1.0",
  };

  it("sends a documented Chat Completions JSON request with session and user-agent headers", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: '{"title":"ok"}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const provider = new OpenCodeGoProvider(config, fakeFetch);

    const text = await provider.generateJson({
      system: "system rules",
      messages: [{ role: "user", content: "Explain Redis" }],
      sessionId: "ses_abc123",
    });

    expect(text).toBe('{"title":"ok"}');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions",
    );
    expect(calls[0].init.method).toBe("POST");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-secret-key");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["User-Agent"]).toBe("theater-mode-learning/1.0");
    expect(headers["x-opencode-session"]).toBe("ses_abc123");

    const body = JSON.parse(String(calls[0].init.body));
    expect(body.model).toBe("deepseek-v4.1-flash");
    expect(body.stream).toBe(false);
    expect(body.messages).toEqual([
      { role: "system", content: "system rules" },
      { role: "user", content: "Explain Redis" },
    ]);
  });

  it("streams text deltas from Chat Completions SSE, including split chunks", async () => {
    const fakeFetch: typeof fetch = async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"lo, "}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"world"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      ]);
    const provider = new OpenCodeGoProvider(config, fakeFetch);

    const parts: string[] = [];
    for await (const part of provider.streamText({
      system: "sys",
      messages: [{ role: "user", content: "hi" }],
      sessionId: "ses_stream",
    })) {
      parts.push(part);
    }

    expect(parts).toEqual(["Hel", "lo, ", "world"]);
  });

  it("handles a single SSE event split across many network chunks and ignores reasoning deltas", async () => {
    const fakeFetch: typeof fetch = async () =>
      sseResponse([
        "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"thinking...\"}}]}\n\n",
        "data: {\"choices\":[{\"delta\":{\"con",
        "tent\":\"A\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"B\"}}]}\n\n",
        "data: [DONE]\n\n",
      ]);
    const provider = new OpenCodeGoProvider(config, fakeFetch);
    const parts: string[] = [];
    for await (const part of provider.streamText({
      system: "sys",
      messages: [],
      sessionId: "ses_x",
    })) {
      parts.push(part);
    }
    expect(parts).toEqual(["A", "B"]);
  });

  it("maps provider failures to safe error codes without leaking the key", async () => {
    const errorResponse = (status: number, body: unknown = { error: { message: "nope" } }) => {
      const fakeFetch: typeof fetch = async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      return new OpenCodeGoProvider(config, fakeFetch);
    };

    const cases: Array<[number, string]> = [
      [401, "auth"],
      [403, "auth"],
      [400, "invalid_request"],
      [429, "rate_limit"],
      [500, "upstream"],
      [503, "upstream"],
    ];
    for (const [status, code] of cases) {
      const provider = errorResponse(status);
      await expect(
        provider.generateJson({ system: "s", messages: [], sessionId: "ses_err" }),
      ).rejects.toMatchObject({ name: "LlmProviderError", code, status });
      try {
        await provider.generateJson({ system: "s", messages: [], sessionId: "ses_err" });
      } catch (error) {
        expect(error).toBeInstanceOf(LlmProviderError);
        expect((error as Error).message).not.toContain("test-secret-key");
      }
    }
  });

  it("rejects empty non-streaming responses", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "   " } }] }), {
        status: 200,
      });
    const provider = new OpenCodeGoProvider(config, fakeFetch);
    await expect(
      provider.generateJson({ system: "s", messages: [], sessionId: "ses_empty" }),
    ).rejects.toMatchObject({ code: "upstream" });
  });

  it("surfaces an upstream error sent inside an SSE stream", async () => {
    const fakeFetch: typeof fetch = async () =>
      sseResponse([
        'data: {"error":{"message":"model unavailable"}}\n\n',
      ]);
    const provider = new OpenCodeGoProvider(config, fakeFetch);
    const iterate = async () => {
      for await (const part of provider.streamText({
        system: "s",
        messages: [],
        sessionId: "ses_s",
      })) {
        void part;
      }
    };
    await expect(iterate()).rejects.toMatchObject({ code: "upstream" });
  });

  it("maps abort and timeout failures distinctly", async () => {
    const timeoutFetch: typeof fetch = async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    };
    const abortFetch: typeof fetch = async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    };
    await expect(
      new OpenCodeGoProvider(config, timeoutFetch).generateJson({
        system: "s",
        messages: [],
        sessionId: "ses_t",
      }),
    ).rejects.toMatchObject({ code: "timeout" });
    await expect(
      new OpenCodeGoProvider(config, abortFetch).generateJson({
        system: "s",
        messages: [],
        sessionId: "ses_a",
      }),
    ).rejects.toMatchObject({ code: "aborted" });
  });
});
