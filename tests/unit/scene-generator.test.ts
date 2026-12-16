// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LlmProviderError, type LlmProvider, type LlmRequest } from "@/lib/ai/provider";
import {
  generateValidatedScene,
  type SceneProgressEvent,
} from "@/lib/ai/scene-generator";
import { validateScene } from "@/lib/scene/validate";
import { makeValidScene } from "../fixtures/scenes";

type ScriptStep =
  | { kind: "text"; text: string }
  | { kind: "error"; error: LlmProviderError };

class ScriptedProvider implements LlmProvider {
  readonly name = "scripted";
  readonly calls: LlmRequest[] = [];

  constructor(private readonly script: ScriptStep[]) {}

  async generateJson(request: LlmRequest): Promise<string> {
    this.calls.push({
      ...request,
      messages: request.messages.map((message) => ({ ...message })),
    });
    const next = this.script.shift();
    if (!next) throw new Error("Scripted provider ran out of responses");
    if (next.kind === "error") throw next.error;
    return next.text;
  }

  async *streamText(): AsyncIterable<string> {
    yield "";
  }
}

const validScene = { ...makeValidScene(), template: "sequence" as const };

function validText(scene: unknown = validScene): string {
  return JSON.stringify(scene);
}

function run(pipeline: ScriptedProvider, extra: Partial<Parameters<typeof generateValidatedScene>[0]> = {}) {
  const progress: SceneProgressEvent[] = [];
  return {
    progress,
    result: generateValidatedScene({
      provider: pipeline,
      input: { topic: "How a tiny job queue works" },
      sessionId: "ses_test",
      onProgress: (event) => progress.push(event),
      retryDelayMs: 0,
      ...extra,
    }),
  };
}

describe("generateValidatedScene", () => {
  it("returns a validated, positioned scene on the first try and reports real stages", async () => {
    const provider = new ScriptedProvider([{ kind: "text", text: validText() }]);
    const { result, progress } = run(provider);
    const outcome = await result;

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.attempts).toBe(1);
      expect(validateScene(outcome.scene).success).toBe(true);
      expect(outcome.positioned.nodes).toHaveLength(3);
      expect(outcome.positioned.edges.length).toBeGreaterThan(0);
    }
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0].sessionId).toBe("ses_test");
    expect(provider.calls[0].system).toContain("Return only JSON");
    expect(provider.calls[0].messages[0].content).toContain("How a tiny job queue works");

    expect(progress.map((event) => event.stage)).toEqual([
      "planning",
      "building",
      "checking",
      "laying-out",
    ]);
    expect(progress.filter((event) => event.stage === "checking")[0].message).toMatch(/passed/i);
  });

  it("sends semantic validation errors back to the model and accepts a repaired second attempt", async () => {
    const broken = makeValidScene();
    broken.edges[0].to = "ghost";
    const provider = new ScriptedProvider([
      { kind: "text", text: validText(broken) },
      { kind: "text", text: validText() },
    ]);
    const { result, progress } = run(provider);
    const outcome = await result;

    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.attempts).toBe(2);
    expect(provider.calls).toHaveLength(2);

    const retryMessages = provider.calls[1].messages;
    expect(retryMessages).toHaveLength(3);
    expect(retryMessages[1].role).toBe("assistant");
    expect(retryMessages[1].content).toContain('"ghost"');
    expect(retryMessages[2].role).toBe("user");
    expect(retryMessages[2].content).toContain('unknown target node "ghost"');
    expect(retryMessages[2].content).toMatch(/corrected JSON/i);

    expect(progress.map((event) => `${event.stage}:${event.attempt ?? 1}`)).toEqual([
      "planning:1",
      "building:1",
      "checking:1",
      "building:2",
      "checking:2",
      "laying-out:2",
    ]);
  });

  it("also retries when the model returns non-JSON or markdown-wrapped prose", async () => {
    const provider = new ScriptedProvider([
      { kind: "text", text: "Here is your scene:\n{not json}" },
      { kind: "text", text: validText() },
    ]);
    const { result } = run(provider);
    const outcome = await result;
    expect(outcome.ok).toBe(true);
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1].messages[2].content).toMatch(/not valid JSON|JSON object/i);
  });

  it("accepts a fenced JSON block from the model", async () => {
    const provider = new ScriptedProvider([
      { kind: "text", text: "```json\n" + validText() + "\n```" },
    ]);
    const { result } = run(provider);
    expect((await result).ok).toBe(true);
    expect(provider.calls).toHaveLength(1);
  });

  it("retries at most twice (three attempts total) and reports the final validation errors", async () => {
    const broken = makeValidScene();
    broken.steps[0].packets![0].edge = "missing-edge";
    const provider = new ScriptedProvider([
      { kind: "text", text: validText(broken) },
      { kind: "text", text: validText(broken) },
      { kind: "text", text: validText(broken) },
      { kind: "text", text: validText() },
    ]);
    const { result, progress } = run(provider);
    const outcome = await result;

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe("validation");
      expect(outcome.attempts).toBe(3);
      expect(outcome.message).toMatch(/after 3 attempts/i);
      if (outcome.reason === "validation") {
        expect(outcome.errors.join("\n")).toContain('unknown packet edge "missing-edge"');
      }
    }
    expect(provider.calls).toHaveLength(3);
    expect(progress.map((event) => event.stage)).toEqual([
      "planning",
      "building",
      "checking",
      "building",
      "checking",
      "building",
      "checking",
    ]);
    expect(progress.some((event) => event.stage === "laying-out")).toBe(false);
  });

  it("does not retry auth or configuration failures and never leaks secrets", async () => {
    const provider = new ScriptedProvider([
      {
        kind: "error",
        error: new LlmProviderError(
          "auth",
          "The AI provider rejected the server's API key. Check OPENCODE_API_KEY.",
          401,
        ),
      },
    ]);
    const { result, progress } = run(provider);
    const outcome = await result;

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe("provider");
      expect(outcome.attempts).toBe(1);
      expect(outcome.message).toMatch(/rejected the server's API key/i);
      if (outcome.reason === "provider") {
        expect(outcome.code).toBe("auth");
      }
    }
    expect(provider.calls).toHaveLength(1);
    expect(progress.map((event) => event.stage)).toEqual(["planning", "building"]);
  });

  it("retries temporary provider failures within the same two-retry budget", async () => {
    const provider = new ScriptedProvider([
      { kind: "error", error: new LlmProviderError("upstream", "Temporary provider outage.", 503) },
      { kind: "text", text: validText() },
    ]);
    const { result, progress } = run(provider);
    const outcome = await result;

    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.attempts).toBe(2);
    expect(provider.calls).toHaveLength(2);
    expect(progress.map((event) => event.stage)).toEqual([
      "planning",
      "building",
      "building",
      "checking",
      "laying-out",
    ]);
  });

  it("gives up after three temporary provider failures", async () => {
    const provider = new ScriptedProvider([
      { kind: "error", error: new LlmProviderError("rate_limit", "Too many requests.", 429) },
      { kind: "error", error: new LlmProviderError("rate_limit", "Too many requests.", 429) },
      { kind: "error", error: new LlmProviderError("rate_limit", "Too many requests.", 429) },
    ]);
    const { result } = run(provider);
    const outcome = await result;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe("provider");
      expect(outcome.attempts).toBe(3);
      if (outcome.reason === "provider") {
        expect(outcome.code).toBe("rate_limit");
      }
    }
    expect(provider.calls).toHaveLength(3);
  });

  it("stops immediately when the caller has already aborted", async () => {
    const provider = new ScriptedProvider([{ kind: "text", text: validText() }]);
    const controller = new AbortController();
    controller.abort();
    const { result, progress } = run(provider, { signal: controller.signal });
    const outcome = await result;

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe("aborted");
    expect(provider.calls).toHaveLength(0);
    expect(progress).toHaveLength(0);
  });

  it("does not retry when the provider aborts because the caller cancelled", async () => {
    const provider = new ScriptedProvider([
      { kind: "error", error: new LlmProviderError("aborted", "The request was cancelled.") },
    ]);
    const { result } = run(provider);
    const outcome = await result;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe("aborted");
    expect(provider.calls).toHaveLength(1);
  });
});
