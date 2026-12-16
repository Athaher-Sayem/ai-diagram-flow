/**
 * Live evaluation for Phase 3: asks OpenCode Go for real scenes on 12 topics
 * and writes a summary table. Run with:
 *   npx tsx scripts/evaluate-scenes.ts
 * Uses the server-side key from the environment without ever printing it.
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getOpenCodeConfig, OpenCodeGoProvider } from "@/lib/ai";
import { generateValidatedScene } from "@/lib/ai/scene-generator";
import { buildAnswerPlan } from "@/lib/answers/plan";
import { sceneSchema, stepHasFailure } from "@/lib/scene/schema";
import { validateScene } from "@/lib/scene/validate";

type EvalTopic = { topic: string; expectedTemplate: string };

const TOPICS: EvalTopic[] = [
  { topic: "How Redis caching works behind the scenes", expectedTemplate: "architecture" },
  { topic: "What happens when a browser loads a web page", expectedTemplate: "sequence" },
  { topic: "How a WebSocket connection is established", expectedTemplate: "sequence" },
  { topic: "How OAuth 2.0 authorization code flow works", expectedTemplate: "sequence" },
  { topic: "How an AI model turns a prompt into a response", expectedTemplate: "pipeline" },
  { topic: "How a CI/CD pipeline deploys a web app", expectedTemplate: "pipeline" },
  { topic: "How a for loop repeats work in a program", expectedTemplate: "loop" },
  { topic: "How retry with exponential backoff works", expectedTemplate: "loop" },
  { topic: "How HTTP status codes are grouped", expectedTemplate: "tree" },
  { topic: "How a file system organizes folders and files", expectedTemplate: "tree" },
  { topic: "How gradient descent trains a neural network", expectedTemplate: "loop" },
  { topic: "How DNS resolves a domain name", expectedTemplate: "tree" },
];

type EvalResult = {
  topic: string;
  expectedTemplate: string;
  ok: boolean;
  template?: string;
  title?: string;
  steps?: number;
  nodes?: number;
  edges?: number;
  visuals?: number;
  codeBlocks?: number;
  failureStep?: boolean;
  answerSections?: string[];
  answerSectionCoverage?: string;
  attempts?: number;
  seconds: number;
  grade?: "pass" | "needs-review";
  concerns?: string[];
  error?: string;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function evaluateTopic(
  entry: EvalTopic,
  config: NonNullable<ReturnType<typeof getOpenCodeConfig>>,
): Promise<EvalResult> {
  const started = Date.now();
  const provider = new OpenCodeGoProvider(config);
  const sessionId = `ses_eval_${randomUUID().replace(/-/g, "")}`;
  const progress: string[] = [];

  try {
    const outcome = await generateValidatedScene({
      provider,
      input: { topic: entry.topic, material: null },
      sessionId,
      onProgress: (event) => progress.push(`${event.stage}:${event.message}`),
    });
    const seconds = Math.round((Date.now() - started) / 100) / 10;

    if (!outcome.ok) {
      return {
        topic: entry.topic,
        expectedTemplate: entry.expectedTemplate,
        ok: false,
        attempts: outcome.attempts,
        seconds,
        error:
          outcome.reason === "provider"
            ? `provider/${outcome.code}: ${outcome.message}`
            : outcome.reason === "validation"
              ? `validation: ${outcome.errors.slice(0, 4).join(" | ")}`
              : "aborted",
      };
    }

    const scene = outcome.scene;
    // Re-validate independently of the pipeline for the report.
    const recheck = validateScene(sceneSchema.parse(scene));
    if (!recheck.success) {
      return {
        topic: entry.topic,
        expectedTemplate: entry.expectedTemplate,
        ok: false,
        seconds,
        error: `recheck failed: ${recheck.errors.slice(0, 4).join(" | ")}`,
      };
    }

    const plan = buildAnswerPlan(scene);
    const stepsWithSlug = scene.steps.filter((step) => step.answerSection).length;
    const concerns: string[] = [];
    if (plan.length < 3 || plan.length > 6) {
      concerns.push(`answer sections ${plan.length} (want 3-6)`);
    }
    if (stepsWithSlug < scene.steps.length) {
      concerns.push(`${scene.steps.length - stepsWithSlug} step(s) without answerSection`);
    }
    if (!scene.steps.some((step) => stepHasFailure(step))) {
      concerns.push("no explicit failure step");
    }
    if (new Set(scene.steps.map((step) => step.title)).size !== scene.steps.length) {
      concerns.push("duplicate step titles");
    }
    if (new Set(scene.nodes.map((node) => node.label)).size !== scene.nodes.length) {
      concerns.push("duplicate node labels");
    }
    const visualCount = scene.steps.filter((step) => step.visual).length;
    if (visualCount === 0) concerns.push("no visual blocks");
    const grade = concerns.length === 0 ? "pass" : "needs-review";

    return {
      topic: entry.topic,
      expectedTemplate: entry.expectedTemplate,
      ok: true,
      template: scene.template,
      title: scene.title,
      steps: scene.steps.length,
      nodes: scene.nodes.length,
      edges: scene.edges.length,
      visuals: visualCount,
      codeBlocks: scene.steps.filter((step) => step.code).length,
      failureStep: scene.steps.some((step) => stepHasFailure(step)),
      answerSections: plan.map((section) => section.id),
      answerSectionCoverage: `${stepsWithSlug}/${scene.steps.length}`,
      attempts: outcome.attempts,
      seconds,
      grade,
      concerns,
    };
  } catch (error) {
    return {
      topic: entry.topic,
      expectedTemplate: entry.expectedTemplate,
      ok: false,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      error: error instanceof Error ? `${error.name}: ${error.message}` : "unknown error",
    };
  }
}

function buildMarkdown(results: EvalResult[], date: string): string {
  const passed = results.filter((result) => result.ok && result.grade === "pass").length;
  const valid = results.filter((result) => result.ok).length;
  const templates = [...new Set(results.filter((r) => r.ok).map((r) => r.template))].sort();
  const lines = [
    "# Phase 3 — live scene-generation evaluation",
    "",
    `Run: ${date} · Model: OPENCODE_MODEL env (default deepseek-v4.1-flash) through OpenCode Go`,
    "",
    `**Summary:** ${valid}/${results.length} topics produced valid scenes; ${passed}/${results.length} passed every readability heuristic. Templates observed: ${templates.join(", ") || "none"}.`,
    "",
    "| # | Topic | Template (expected) | Steps / Nodes | Visuals | Failure step | Answer sections | Attempts | Time | Grade |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...results.map((result, index) => {
      const template = result.ok
        ? `${result.template} (${result.expectedTemplate})`
        : `— (${result.expectedTemplate})`;
      if (!result.ok) {
        return `| ${index + 1} | ${result.topic} | ${template} | — | — | — | — | ${result.attempts ?? "—"} | ${result.seconds}s | FAIL: ${(result.error ?? "").replace(/\|/g, "/").slice(0, 160)} |`;
      }
      return `| ${index + 1} | ${result.topic} | ${template} | ${result.steps} / ${result.nodes} | ${result.visuals} | ${result.failureStep ? "yes" : "no"} | ${result.answerSections?.length ?? 0} (${result.answerSectionCoverage}) | ${result.attempts} | ${result.seconds}s | ${result.grade}${result.concerns?.length ? `: ${result.concerns.join("; ")}` : ""} |`;
    }),
    "",
    "Each row comes from the same `generateValidatedScene` pipeline used by `/api/lessons`: schema validation, reference checks, up to two repair retries, then ELK/custom layout. Valid scenes must pass `validateScene` again after the pipeline, and the readability heuristics flag missing failure steps, missing visuals, duplicate labels, or answer sections outside 3–6.",
    "",
  ];
  return lines.join("\n");
}

async function main() {
  const config = getOpenCodeConfig();
  if (!config) {
    console.error("No OpenCode key found in the server environment.");
    process.exitCode = 1;
    return;
  }

  const resolvedConfig: NonNullable<ReturnType<typeof getOpenCodeConfig>> = config;
  const concurrency = Math.max(1, Math.min(4, Number(process.env.EVAL_CONCURRENCY ?? 2)));
  console.log(`Running live scene evaluation for ${TOPICS.length} topics at concurrency ${concurrency} (model ${resolvedConfig.model})`);
  const results: EvalResult[] = new Array(TOPICS.length);
  let nextIndex = 0;

  async function worker(workerId: number) {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= TOPICS.length) return;
      const smallDelay = workerId > 0 ? workerId * 150 : 0;
      if (smallDelay) await sleep(smallDelay);
      const result = await evaluateTopic(TOPICS[index], resolvedConfig);
      results[index] = result;
      console.log(
        `[${workerId}] ${index + 1}/${TOPICS.length} ${result.ok ? `${result.template} · ${result.steps} steps · ${result.seconds}s · ${result.grade}` : `FAILED (${result.seconds}s): ${result.error}`} — ${TOPICS[index].topic}`,
      );
    }
  }

  await Promise.all([0, 1, 2].slice(0, concurrency).map((workerId) => worker(workerId)));

  const outDir = path.join(process.cwd(), ".superpowers", "evals");
  await mkdir(outDir, { recursive: true });
  const date = new Date().toISOString();
  await writeFile(
    path.join(outDir, "scene-eval.json"),
    JSON.stringify({ date, model: resolvedConfig.model, results }, null, 2),
    "utf8",
  );
  const markdown = buildMarkdown(results, date);
  const docDir = path.join(process.cwd(), "docs", "evaluations");
  await mkdir(docDir, { recursive: true });
  await writeFile(path.join(docDir, "phase-3-live-evaluation.md"), markdown, "utf8");
  console.log("Wrote docs/evaluations/phase-3-live-evaluation.md");
  console.log(markdown);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.name : "unknown error");
  process.exit(1);
});
