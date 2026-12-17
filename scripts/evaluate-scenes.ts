/**
 * Live evaluation for the outline-first pipeline: asks the configured
 * OpenAI-compatible AI provider for a validated lesson plan first, then a
 * scene that must conform to that plan, and writes a summary table. Run with:
 *   npm run evaluate:scenes
 * Optional env: EVAL_LIMIT (number of topics), EVAL_CONCURRENCY (1-4).
 * Uses AI_PROVIDER, AI_API_KEY, AI_MODEL, and AI_BASE_URL from the server
 * environment without ever printing the key.
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getAiConfig, OpenAICompatibleProvider, type AiConfig } from "@/lib/ai";
import { generateLessonPlan } from "@/lib/ai/plan-generator";
import { generateValidatedScene } from "@/lib/ai/scene-generator";
import { lessonPlanAnswerSections } from "@/lib/lessons/plan";
import { assessSceneCraft } from "@/lib/scene/craft";
import { validateSceneAgainstPlan } from "@/lib/scene/plan-conformance";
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
  planChapters?: number;
  plannedSteps?: number;
  checkpoints?: number;
  steps?: number;
  nodes?: number;
  edges?: number;
  visuals?: number;
  codeBlocks?: number;
  failureStep?: boolean;
  conformanceIssues?: number;
  craftConcerns?: string[];
  answerSections?: number;
  planAttempts?: number;
  sceneAttempts?: number;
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
  config: AiConfig,
): Promise<EvalResult> {
  const started = Date.now();
  const provider = new OpenAICompatibleProvider(config);
  const sessionId = `ses_eval_${randomUUID().replace(/-/g, "")}`;
  const input = { topic: entry.topic, material: null };
  const elapsedSeconds = () => Math.round((Date.now() - started) / 100) / 10;

  try {
    const planOutcome = await generateLessonPlan({ provider, input, sessionId });
    if (!planOutcome.ok) {
      return {
        topic: entry.topic,
        expectedTemplate: entry.expectedTemplate,
        ok: false,
        planAttempts: planOutcome.attempts,
        seconds: elapsedSeconds(),
        error:
          planOutcome.reason === "provider"
            ? `plan/provider/${planOutcome.code}: ${planOutcome.message}`
            : planOutcome.reason === "validation"
              ? `plan/validation: ${planOutcome.errors.slice(0, 4).join(" | ")}`
              : "plan/aborted",
      };
    }

    const plan = planOutcome.plan;
    const planSections = lessonPlanAnswerSections(plan);
    const sceneOutcome = await generateValidatedScene({
      provider,
      input,
      sessionId,
      plan,
    });

    if (!sceneOutcome.ok) {
      return {
        topic: entry.topic,
        expectedTemplate: entry.expectedTemplate,
        ok: false,
        template: plan.template,
        planChapters: plan.chapters.length,
        plannedSteps: plan.chapters.reduce((total, chapter) => total + chapter.steps.length, 0),
        planAttempts: planOutcome.attempts,
        sceneAttempts: sceneOutcome.attempts,
        seconds: elapsedSeconds(),
        error:
          sceneOutcome.reason === "provider"
            ? `scene/provider/${sceneOutcome.code}: ${sceneOutcome.message}`
            : sceneOutcome.reason === "validation"
              ? `scene/validation: ${sceneOutcome.errors.slice(0, 4).join(" | ")}`
              : "scene/aborted",
      };
    }

    const scene = sceneOutcome.scene;
    const recheck = validateScene(sceneSchema.parse(scene));
    if (!recheck.success) {
      return {
        topic: entry.topic,
        expectedTemplate: entry.expectedTemplate,
        ok: false,
        seconds: elapsedSeconds(),
        error: `recheck failed: ${recheck.errors.slice(0, 4).join(" | ")}`,
      };
    }

    const conformance = validateSceneAgainstPlan(scene, plan);
    const craftConcerns = assessSceneCraft(scene, plan);
    const concerns: string[] = [];
    if (conformance.length > 0) {
      concerns.push(`${conformance.length} plan conformance issue(s)`);
    }
    if (plan.chapters.length < 3 || plan.chapters.length > 6) {
      concerns.push(`plan chapters ${plan.chapters.length} (want 3-6)`);
    }
    if (planSections.length !== plan.chapters.length) {
      concerns.push("plan answer sections do not match chapters");
    }
    if (scene.steps.length !== plan.chapters.reduce((total, c) => total + c.steps.length, 0)) {
      concerns.push("scene steps do not match planned step count");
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
    if (scene.template !== entry.expectedTemplate) {
      concerns.push(`template ${scene.template} (expected ${entry.expectedTemplate})`);
    }
    const grade = concerns.length === 0 ? "pass" : "needs-review";

    return {
      topic: entry.topic,
      expectedTemplate: entry.expectedTemplate,
      ok: true,
      template: scene.template,
      title: scene.title,
      planChapters: plan.chapters.length,
      plannedSteps: plan.chapters.reduce((total, chapter) => total + chapter.steps.length, 0),
      checkpoints: plan.chapters.filter((chapter) => chapter.checkpoint !== null).length,
      steps: scene.steps.length,
      nodes: scene.nodes.length,
      edges: scene.edges.length,
      visuals: visualCount,
      codeBlocks: scene.steps.filter((step) => step.code).length,
      failureStep: scene.steps.some((step) => stepHasFailure(step)),
      conformanceIssues: conformance.length,
      craftConcerns,
      answerSections: planSections.length,
      planAttempts: planOutcome.attempts,
      sceneAttempts: sceneOutcome.attempts,
      seconds: elapsedSeconds(),
      grade,
      concerns,
    };
  } catch (error) {
    return {
      topic: entry.topic,
      expectedTemplate: entry.expectedTemplate,
      ok: false,
      seconds: elapsedSeconds(),
      error: error instanceof Error ? `${error.name}: ${error.message}` : "unknown error",
    };
  }
}

function buildMarkdown(results: EvalResult[], date: string, config: AiConfig): string {
  const passed = results.filter((result) => result.ok && result.grade === "pass").length;
  const valid = results.filter((result) => result.ok).length;
  const templates = [...new Set(results.filter((r) => r.ok).map((r) => r.template))].sort();
  const lines = [
    "# Outline-first — live lesson-plan and scene evaluation",
    "",
    `Run: ${date} · Provider: ${config.provider} · Model: ${config.model} (AI_MODEL env via OpenAI-compatible Chat Completions)`,
    "",
    `**Summary:** ${valid}/${results.length} topics produced a valid plan + conforming scene; ${passed}/${results.length} passed every heuristic. Templates observed: ${templates.join(", ") || "none"}.`,
    "",
    "| # | Topic | Template (expected) | Plan (chapters / steps / checkpoints) | Scene steps / nodes | Visuals / code | Conformance issues | Craft concerns | Attempts (plan / scene) | Time | Grade |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...results.map((result, index) => {
      const template = result.template
        ? `${result.template} (${result.expectedTemplate})`
        : `— (${result.expectedTemplate})`;
      if (!result.ok) {
        return `| ${index + 1} | ${result.topic} | ${template} | — | — | — | — | — | ${result.planAttempts ?? "—"} / ${result.sceneAttempts ?? "—"} | ${result.seconds}s | FAIL: ${(result.error ?? "").replace(/\|/g, "/").slice(0, 180)} |`;
      }
      return `| ${index + 1} | ${result.topic} | ${template} | ${result.planChapters} / ${result.plannedSteps} / ${result.checkpoints} | ${result.steps} / ${result.nodes} | ${result.visuals} / ${result.codeBlocks} | ${result.conformanceIssues} | ${result.craftConcerns?.length ?? 0} | ${result.planAttempts} / ${result.sceneAttempts} | ${result.seconds}s | ${result.grade}${result.concerns?.length ? `: ${result.concerns.join("; ")}` : ""} |`;
    }),
    "",
    "Each row runs the same pipeline as `POST /api/lessons`: `generateLessonPlan` (schema validation, repair retries, template choice) followed by `generateValidatedScene` with the plan attached (validated scene + `validateSceneAgainstPlan` conformance + one deterministic craft-review polish pass + ELK layout). The scene is re-validated independently for this report, and craft concerns are listed for transparency.",
    "",
  ];
  return lines.join("\n");
}

async function main() {
  const config = getAiConfig();
  if (!config) {
    console.error(
      "No OpenAI-compatible AI provider configured. Set AI_API_KEY, AI_MODEL, and AI_BASE_URL in the server environment.",
    );
    process.exitCode = 1;
    return;
  }

  const limitRaw = Number(process.env.EVAL_LIMIT ?? TOPICS.length);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(TOPICS.length, Math.floor(limitRaw)) : TOPICS.length;
  const topics = TOPICS.slice(0, limit);

  const resolvedConfig: AiConfig = config;
  const concurrency = Math.max(1, Math.min(4, Number(process.env.EVAL_CONCURRENCY ?? 2)));
  console.log(
    `Running live outline-first evaluation for ${topics.length} topic(s) at concurrency ${concurrency} (provider ${resolvedConfig.provider}, model ${resolvedConfig.model})`,
  );
  const results: EvalResult[] = new Array(topics.length);
  let nextIndex = 0;

  async function worker(workerId: number) {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= topics.length) return;
      const smallDelay = workerId > 0 ? workerId * 150 : 0;
      if (smallDelay) await sleep(smallDelay);
      const result = await evaluateTopic(topics[index], resolvedConfig);
      results[index] = result;
      console.log(
        `[${workerId}] ${index + 1}/${topics.length} ${
          result.ok
            ? `${result.template} · ${result.planChapters}ch/${result.steps} steps · ${result.seconds}s · ${result.grade}`
            : `FAILED (${result.seconds}s): ${result.error}`
        } — ${topics[index].topic}`,
      );
    }
  }

  await Promise.all([0, 1, 2, 3].slice(0, concurrency).map((workerId) => worker(workerId)));

  const outDir = path.join(process.cwd(), ".superpowers", "evals");
  await mkdir(outDir, { recursive: true });
  const date = new Date().toISOString();
  await writeFile(
    path.join(outDir, "plan-first-eval.json"),
    JSON.stringify(
      { date, provider: resolvedConfig.provider, model: resolvedConfig.model, results },
      null,
      2,
    ),
    "utf8",
  );
  const markdown = buildMarkdown(results, date, resolvedConfig);
  const docDir = path.join(process.cwd(), "docs", "evaluations");
  await mkdir(docDir, { recursive: true });
  await writeFile(path.join(docDir, "plan-first-live-evaluation.md"), markdown, "utf8");
  console.log("Wrote docs/evaluations/plan-first-live-evaluation.md");
  console.log(markdown);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.name : "unknown error");
  process.exit(1);
});
