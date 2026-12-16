// @vitest-environment node
import { describe, expect, it } from "vitest";
import { generateAnswer } from "@/lib/ai/answer-generator";
import { LlmProviderError, type LlmProvider, type LlmRequest } from "@/lib/ai/provider";
import { buildAnswerPlan } from "@/lib/answers/plan";
import { makeValidScene } from "../fixtures/scenes";

type ScriptedStream = { chunks?: string[]; error?: LlmProviderError };

class ScriptedStreamProvider implements LlmProvider {
  readonly name = "scripted-stream";
  readonly calls: LlmRequest[] = [];

  constructor(private readonly streams: ScriptedStream[]) {}

  async generateJson(): Promise<string> {
    throw new Error("generateJson is not used by the answer generator");
  }

  async *streamText(request: LlmRequest): AsyncIterable<string> {
    this.calls.push({
      ...request,
      messages: request.messages.map((message) => ({ ...message })),
    });
    const next = this.streams.shift();
    if (!next) throw new Error("No scripted stream left");
    if (next.error) throw next.error;
    for (const chunk of next.chunks ?? []) yield chunk;
  }
}

function splitIntoChunks(text: string, size = 23): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    chunks.push(text.slice(index, index + size));
  }
  return chunks;
}

const scene = makeValidScene();
const plan = buildAnswerPlan(scene);

const FULL_ANSWER = [
  "[[SECTION:accept]]",
  "The API accepts the job and hands it to a worker.",
  "",
  "[[SECTION:work]]",
  "The worker loads the job row from the **database**.",
  "",
  "[[SECTION:failure]]",
  "If the job fails, the worker records the failure so it can be retried.",
  "",
  "[[SECTION:wrap-up]]",
  "The API replies quickly, and failed jobs move to a retry queue.",
  "",
  "[[FOLLOWUPS]]",
  "- What happens if two workers pick up the same job?",
  "- How would you choose a retry delay?",
  "- What should the API return if a job is still queued?",
].join("\n");

describe("generateAnswer", () => {
  it("streams section deltas, returns complete sections and follow-ups", async () => {
    const provider = new ScriptedStreamProvider([{ chunks: splitIntoChunks(FULL_ANSWER, 17) }]);
    const deltas: Array<{ sectionId: string; delta: string }> = [];

    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_answer",
      mode: "initial",
      topic: "How a tiny job queue works",
      scene,
      plan,
      onDelta: (sectionId, delta) => deltas.push({ sectionId, delta }),
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.sections.map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
    expect(outcome.sections[1]).toEqual({
      id: "work",
      heading: "Worker loads the row",
      stepIds: ["s2"],
      body: "The worker loads the job row from the **database**.",
    });
    expect(outcome.followUps).toEqual([
      "What happens if two workers pick up the same job?",
      "How would you choose a retry delay?",
      "What should the API return if a job is still queued?",
    ]);

    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0].sessionId).toBe("ses_answer");
    expect(provider.calls[0].system).toContain("OUTPUT FORMAT");
    expect(provider.calls[0].system).toMatch(/\[\[SECTION:<id>\]\]/);
    expect(provider.calls[0].system).toMatch(/Never output raw HTML/i);
    const userPrompt = provider.calls[0].messages[0].content;
    expect(userPrompt).toContain("Topic: How a tiny job queue works");
    expect(userPrompt).toContain("VALIDATED SCENE SCRIPT");
    expect(userPrompt).toContain('"title":"How a tiny job queue works"');
    expect(userPrompt).toContain("[[SECTION:accept]]");
    expect(userPrompt).toContain("Write the complete written answer now");

    const streamed = new Map<string, string>();
    for (const item of deltas) streamed.set(item.sectionId, (streamed.get(item.sectionId) ?? "") + item.delta);
    for (const section of outcome.sections) {
      expect(streamed.get(section.id)?.trim()).toBe(section.body);
    }
    expect(deltas.some((item) => item.sectionId === "work" && item.delta.includes("database"))).toBe(true);
  });

  it("runs one repair pass when an initial answer leaves required sections empty", async () => {
    const firstPass = [
      "[[SECTION:accept]]The API accepts the job.",
      "[[SECTION:work]]The worker loads the row.",
      "[[SECTION:wrap-up]]The API replies quickly.",
      "[[FOLLOWUPS]]",
      "- First suggestion from the first pass?",
    ].join("\n");
    const repairPass = [
      "[[SECTION:failure]]The worker marks the job as failed and reports it.",
      "[[FOLLOWUPS]]",
      "- What happens on the next retry?",
      "- How many times should a job retry?",
      "- What should the user see when a job fails?",
    ].join("\n");
    const provider = new ScriptedStreamProvider([
      { chunks: splitIntoChunks(firstPass, 31) },
      { chunks: splitIntoChunks(repairPass, 19) },
    ]);
    const deltas: Array<{ sectionId: string; delta: string }> = [];

    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_repair",
      mode: "initial",
      topic: "How a tiny job queue works",
      scene,
      plan,
      onDelta: (sectionId, delta) => deltas.push({ sectionId, delta }),
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(provider.calls).toHaveLength(2);
    expect(outcome.sections.map((section) => section.id)).toEqual([
      "accept",
      "work",
      "failure",
      "wrap-up",
    ]);
    expect(outcome.sections[2].body).toContain("marks the job as failed");
    expect(outcome.followUps).toEqual([
      "What happens on the next retry?",
      "How many times should a job retry?",
      "What should the user see when a job fails?",
    ]);
    expect(provider.calls[1].messages).toHaveLength(3);
    expect(provider.calls[1].messages[1].role).toBe("assistant");
    expect(provider.calls[1].messages[2].content).toContain("missing or empty: failure");
    expect(deltas.some((item) => item.sectionId === "failure")).toBe(true);
  });

  it("writes only the needed sections for follow-up questions without repair", async () => {
    const provider = new ScriptedStreamProvider([
      {
        chunks: splitIntoChunks(
          "[[SECTION:work]]The worker polls the database while the job runs.\n[[FOLLOWUPS]]\n- How is the poll timed?\n- What happens if the worker dies?",
          13,
        ),
      },
    ]);

    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_repair",
      mode: "followup",
      topic: "How a tiny job queue works",
      scene,
      plan,
      question: "How does the page know the job is still running?",
      previousTurns: [
        {
          id: "turn-1",
          question: null,
          followUps: [],
          sections: [
            { id: "accept", heading: "Accept the job", stepIds: ["s1"], body: "Earlier body." },
          ],
        },
      ],
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.sections).toHaveLength(1);
    expect(outcome.sections[0].id).toBe("work");
    expect(provider.calls).toHaveLength(1);
    const prompt = provider.calls[0].messages[0].content;
    expect(prompt).toContain("THE READER'S FOLLOW-UP QUESTION:");
    expect(prompt).toContain("How does the page know the job is still running?");
    expect(prompt).toContain("PREVIOUS EXPLANATION");
    expect(prompt).toContain("Earlier body.");
    expect(prompt).toMatch(/Answer this follow-up question directly/i);
  });

  it("uses the first plan section as a fallback when the model ignores markers in a single-section answer", async () => {
    const provider = new ScriptedStreamProvider([
      { chunks: ["A plain single-section explanation with ", "no markers at all."] },
    ]);
    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_single",
      mode: "initial",
      topic: "Fallback test",
      scene,
      plan: [{ id: "answer", heading: "Answer", stepIds: [] }],
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.sections).toEqual([
        {
          id: "answer",
          heading: "Answer",
          stepIds: [],
          body: "A plain single-section explanation with no markers at all.",
        },
      ]);
    }
    expect(provider.calls).toHaveLength(1);
  });

  it("returns a provider error when the provider fails mid-stream", async () => {
    const provider = new ScriptedStreamProvider([
      {
        chunks: ["[[SECTION:accept]]Partial text"],
        error: new LlmProviderError("rate_limit", "The AI provider is busy.", 429),
      },
    ]);

    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_fail",
      mode: "initial",
      topic: "Topic",
      scene,
      plan,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe("provider");
      expect(outcome.code).toBe("rate_limit");
      expect(outcome.message).toMatch(/busy/i);
    }
    expect(provider.calls).toHaveLength(1);
  });

  it("maps an external cancellation to an aborted outcome and stops before calling the provider", async () => {
    const provider = new ScriptedStreamProvider([{ chunks: ["unused"] }]);
    const controller = new AbortController();
    controller.abort();

    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_abort",
      mode: "initial",
      topic: "Topic",
      scene,
      plan,
      signal: controller.signal,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe("aborted");
    expect(provider.calls).toHaveLength(0);
  });

  it("maps a provider abort error to an aborted outcome", async () => {
    const provider = new ScriptedStreamProvider([
      { error: new LlmProviderError("aborted", "The request was cancelled.") },
    ]);
    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_abort2",
      mode: "initial",
      topic: "Topic",
      scene,
      plan,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe("aborted");
    expect(provider.calls).toHaveLength(1);
  });

  it("rejects an empty follow-up answer", async () => {
    const provider = new ScriptedStreamProvider([{ chunks: ["   \n"] }]);
    const outcome = await generateAnswer({
      provider,
      sessionId: "ses_empty",
      mode: "followup",
      topic: "Topic",
      scene,
      plan,
      question: "Why?",
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe("provider");
      expect(outcome.message).toMatch(/empty answer/i);
    }
    expect(provider.calls).toHaveLength(1);
  });
});
