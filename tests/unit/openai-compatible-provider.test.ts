// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  AI_NOT_CONFIGURED_MESSAGE,
  DEFAULT_AI_PROVIDER,
  DEFAULT_AI_USER_AGENT,
  buildChatCompletionsUrl,
  getAiConfig,
  type AiConfig,
} from "@/lib/ai/config";
import { LlmProviderError } from "@/lib/ai/provider";
import { OpenAICompatibleProvider } from "@/lib/ai/openai-compatible";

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

describe("OpenAI-compatible AI configuration", () => {
  it("builds Chat Completions URLs from base or full endpoint URLs", () => {
    expect(buildChatCompletionsUrl("https://openrouter.ai/api/v1")).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    expect(buildChatCompletionsUrl("https://example.test/v1///")).toBe(
      "https://example.test/v1/chat/completions",
    );
    expect(buildChatCompletionsUrl("https://example.test/v1/chat/completions")).toBe(
      "https://example.test/v1/chat/completions",
    );
    expect(buildChatCompletionsUrl("  https://example.test/v1/chat/completions/  ")).toBe(
      "https://example.test/v1/chat/completions",
    );
  });

  it("requires AI_API_KEY, AI_MODEL and AI_BASE_URL and ignores legacy OpenCode vars", () => {
    expect(getAiConfig({})).toBeNull();
    expect(getAiConfig({ AI_API_KEY: "key", AI_MODEL: "model" })).toBeNull();
    expect(getAiConfig({ AI_API_KEY: "key", AI_BASE_URL: "https://example.test/v1" })).toBeNull();
    expect(getAiConfig({ AI_MODEL: "model", AI_BASE_URL: "https://example.test/v1" })).toBeNull();
    expect(getAiConfig({ AI_API_KEY: "   ", AI_MODEL: "model", AI_BASE_URL: "https://x.test" })).toBeNull();
    expect(
      getAiConfig({
        OPENCODE_API_KEY: "legacy-key",
        OPENCODE_API: "legacy-key",
        OPENCODE_MODEL: "deepseek-v4.1-flash",
        OPENCODE_BASE_URL: "https://opencode.ai/inference/go",
      }),
    ).toBeNull();
  });

  it("reads server-only AI_* settings at call time with sensible defaults", () => {
    const config = getAiConfig({
      AI_API_KEY: "  provider-key  ",
      AI_MODEL: " vendor/model-id ",
      AI_BASE_URL: "https://openrouter.ai/api/v1/",
    });
    expect(config).toEqual({
      provider: DEFAULT_AI_PROVIDER,
      apiKey: "provider-key",
      model: "vendor/model-id",
      baseUrl: "https://openrouter.ai/api/v1",
      chatCompletionsUrl: "https://openrouter.ai/api/v1/chat/completions",
      userAgent: DEFAULT_AI_USER_AGENT,
    });
    expect(config?.userAgent).toContain("theater-mode-learning/");

    const custom = getAiConfig({
      AI_PROVIDER: "groq",
      AI_API_KEY: "key",
      AI_MODEL: "llama-test",
      AI_BASE_URL: "https://api.groq.com/openai/v1/",
      AI_USER_AGENT: "my-agent/2.0",
    });
    expect(custom?.provider).toBe("groq");
    expect(custom?.model).toBe("llama-test");
    expect(custom?.baseUrl).toBe("https://api.groq.com/openai/v1");
    expect(custom?.chatCompletionsUrl).toBe(
      "https://api.groq.com/openai/v1/chat/completions",
    );
    expect(custom?.userAgent).toBe("my-agent/2.0");
    expect(AI_NOT_CONFIGURED_MESSAGE).toContain("AI_API_KEY");
  });
});

describe("OpenAICompatibleProvider", () => {
  const config: AiConfig = {
    provider: "openrouter",
    apiKey: "test-secret-key",
    model: "vendor/test-model",
    baseUrl: "https://openrouter.ai/api/v1",
    chatCompletionsUrl: "https://openrouter.ai/api/v1/chat/completions",
    userAgent: "theater-mode-learning/1.0",
  };

  it("sends a Chat Completions JSON request with generic provider headers", async () => {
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
    const provider = new OpenAICompatibleProvider(config, fakeFetch);

    const text = await provider.generateJson({
      system: "system rules",
      messages: [{ role: "user", content: "Explain Redis" }],
      sessionId: "ses_abc123",
    });

    expect(provider.name).toBe("openrouter");
    expect(text).toBe('{"title":"ok"}');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(calls[0].init.method).toBe("POST");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-secret-key");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["User-Agent"]).toBe("theater-mode-learning/1.0");
    expect(headers["x-opencode-session"]).toBeUndefined();

    const body = JSON.parse(String(calls[0].init.body));
    expect(body.model).toBe("vendor/test-model");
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
    const provider = new OpenAICompatibleProvider(config, fakeFetch);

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
    const provider = new OpenAICompatibleProvider(config, fakeFetch);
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
      return new OpenAICompatibleProvider(config, fakeFetch);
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
        expect((error as Error).message).not.toContain("OPENCODE");
      }
    }
  });

  it("rejects empty non-streaming responses", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "   " } }] }), {
        status: 200,
      });
    const provider = new OpenAICompatibleProvider(config, fakeFetch);
    await expect(
      provider.generateJson({ system: "s", messages: [], sessionId: "ses_empty" }),
    ).rejects.toMatchObject({ code: "upstream" });
  });

  it("surfaces an upstream error sent inside an SSE stream", async () => {
    const fakeFetch: typeof fetch = async () =>
      sseResponse([
        'data: {"error":{"message":"model unavailable"}}\n\n',
      ]);
    const provider = new OpenAICompatibleProvider(config, fakeFetch);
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
      new OpenAICompatibleProvider(config, timeoutFetch).generateJson({
        system: "s",
        messages: [],
        sessionId: "ses_t",
      }),
    ).rejects.toMatchObject({ code: "timeout" });
    await expect(
      new OpenAICompatibleProvider(config, abortFetch).generateJson({
        system: "s",
        messages: [],
        sessionId: "ses_a",
      }),
    ).rejects.toMatchObject({ code: "aborted" });
  });
});
