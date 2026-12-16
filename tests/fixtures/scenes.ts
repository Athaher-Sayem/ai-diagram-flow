import type { Scene } from "@/lib/scene/schema";

export function makeValidScene(): Scene {
  return {
    title: "How a tiny job queue works",
    template: "architecture",
    nodes: [
      { id: "api", kind: "server", label: "API", role: "Accepts jobs and replies" },
      { id: "worker", kind: "process", label: "Worker", role: "Processes one job at a time" },
      { id: "db", kind: "database", label: "Database", role: "Stores job results" },
    ],
    edges: [
      { id: "api-worker", from: "api", to: "worker", label: "job" },
      { id: "worker-api", from: "worker", to: "api", label: "result" },
      { id: "worker-db", from: "worker", to: "db" },
      { id: "db-worker", from: "db", to: "worker" },
    ],
    steps: [
      {
        id: "s1",
        title: "Accept the job",
        narration: "The API accepts the job and hands it to the worker.",
        why: "Doing slow work inside the request would make the user wait.",
        activeNodes: ["api", "worker"],
        packets: [
          { edge: "api-worker", label: "new job", type: "request" },
          { edge: "worker-api", label: "queued", type: "response" },
        ],
        visual: {
          type: "headers",
          title: "Job envelope · example",
          rows: [
            { name: "id", value: "job_1042" },
            { name: "type", value: "resize-image" },
          ],
        },
        code: {
          file: "api.js",
          language: "js",
          source: "await queue.add('resize', job);\nres.json({ ok: true });",
          highlight: [1],
        },
        answerSection: "accept",
      },
      {
        id: "s2",
        title: "Worker loads the row",
        narration: "The worker asks the database for the job row.",
        why: "The worker needs the job details before it can do any work.",
        activeNodes: ["worker", "db"],
        packets: [
          { edge: "worker-db", label: "SELECT job 1042", type: "request" },
          { edge: "db-worker", label: "job row", type: "response" },
        ],
        visual: {
          type: "kv",
          title: "Job table · example",
          entries: [
            { key: "job_1042", value: "queued", status: "stored" },
          ],
        },
        answerSection: "work",
      },
      {
        id: "s3",
        title: "The worker hits an error",
        narration: "The job fails, so the worker marks it as failed and reports back.",
        why: "Recording the failure lets the user see what happened and retry later.",
        activeNodes: ["worker", "db"],
        packets: [{ edge: "db-worker", label: "write failed", type: "error" }],
        failedNodes: ["db"],
        failedEdges: ["db-worker"],
        visual: {
          type: "kv",
          title: "Job table · example",
          entries: [{ key: "job_1042", value: "failed", status: "error" }],
        },
        code: {
          file: "worker.js",
          language: "js",
          source: "try {\n  await saveResult(job);\n} catch (error) {\n  await markFailed(job);\n}",
          highlight: [3, 4],
        },
        answerSection: "failure",
      },
      {
        id: "s4",
        title: "Tell the client",
        narration: "The API replies immediately while the job keeps working in the background.",
        why: "A quick response keeps the interface responsive even when work is slow.",
        activeNodes: ["api", "worker"],
        packets: [{ edge: "api-worker", label: "poll status", type: "request" }],
        visual: {
          type: "tokens",
          title: "Example tokens",
          tokens: [{ text: "queued" }, { text: "job_1042", kind: "output" }],
        },
        answerSection: "wrap-up",
      },
      {
        id: "s5",
        title: "Retry with backoff",
        narration: "The worker retries failed jobs after a short delay.",
        why: "A temporary problem often fixes itself if we wait before trying again.",
        activeNodes: ["worker", "api", "db"],
        packets: [
          { edge: "worker-api", label: "status update", type: "success" },
          { edge: "api-worker", label: "retry", type: "request" },
        ],
        visual: {
          type: "probabilities",
          title: "Retry outcomes · example",
          items: [
            { label: "succeeds", value: 0.7, chosen: true },
            { label: "fails again", value: 0.3 },
          ],
        },
        answerSection: "wrap-up",
      },
      {
        id: "s6",
        title: "The queue stays healthy",
        narration: "A separate retry queue keeps failing jobs from blocking new ones.",
        why: "Isolating failures protects the happy path for everyone else.",
        activeNodes: ["api", "worker", "db"],
        visual: {
          type: "comparison",
          title: "Before and after",
          columns: ["Without retries", "With retries"],
          rows: [
            { label: "Failed job", cells: ["Lost", "Tried again"] },
            { label: "New jobs", cells: ["Blocked", "Keep moving"] },
          ],
        },
        code: {
          file: "worker.js",
          language: "js",
          source: "await queue.retry(job, { delay: 5000 });",
          highlight: [1],
        },
        answerSection: "wrap-up",
      },
    ],
  };
}
