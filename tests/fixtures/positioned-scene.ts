/** Plain, self-contained scene data for browser-level generation tests (no ELK import). */
export const TINY_SCENE = {
  title: "How a tiny test queue works",
  template: "architecture" as const,
  nodes: [
    { id: "api", kind: "server" as const, label: "API", role: "Accepts jobs and replies" },
    { id: "worker", kind: "process" as const, label: "Worker", role: "Processes one job at a time" },
  ],
  edges: [
    { id: "api-worker", from: "api", to: "worker", label: "job" },
    { id: "worker-api", from: "worker", to: "api", label: "done" },
  ],
  steps: [
    {
      id: "s1",
      title: "Queue the job",
      narration: "The API accepts a job and hands it to the worker.",
      why: "A quick reply keeps the user interface responsive.",
      activeNodes: ["api", "worker"],
      packets: [{ edge: "api-worker", label: "new job", type: "request" as const }],
      visual: {
        type: "kv" as const,
        title: "Queue · example",
        entries: [{ key: "job_1042", value: "queued", status: "stored" as const }],
        note: "Example job row.",
      },
      answerSection: "intro",
    },
    {
      id: "s2",
      title: "Worker accepts",
      narration: "The worker confirms that it picked up the job.",
      why: "The API needs to know the job will not be lost.",
      activeNodes: ["api", "worker"],
      packets: [{ edge: "worker-api", label: "accepted", type: "response" as const }],
      answerSection: "intro",
    },
    {
      id: "s3",
      title: "Check progress",
      narration: "The API asks the worker how the job is going.",
      why: "The page can show live status without blocking.",
      activeNodes: ["api", "worker"],
      packets: [{ edge: "api-worker", label: "poll", type: "request" as const }],
      answerSection: "work",
    },
    {
      id: "s4",
      title: "Still running",
      narration: "The worker replies that the job is still running.",
      why: "Long jobs need honest status updates.",
      activeNodes: ["api", "worker"],
      packets: [{ edge: "worker-api", label: "still running", type: "response" as const }],
      answerSection: "work",
    },
    {
      id: "s5",
      title: "Retry safely",
      narration: "A temporary failure schedules one more attempt.",
      why: "Retries with a delay recover from brief outages.",
      activeNodes: ["api", "worker"],
      packets: [{ edge: "api-worker", label: "retry?", type: "request" as const }],
      answerSection: "wrap-up",
    },
    {
      id: "s6",
      title: "Finish",
      narration: "The worker reports that the job is finished.",
      why: "The result is stored once and the queue can move on.",
      activeNodes: ["api", "worker"],
      packets: [{ edge: "worker-api", label: "done", type: "success" as const }],
      answerSection: "wrap-up",
    },
  ],
};

const forwardGeometry = {
  kind: "polyline" as const,
  points: [
    { x: 248, y: 106 },
    { x: 360, y: 106 },
  ],
};

export const TINY_POSITIONED = {
  scene: TINY_SCENE,
  nodes: [
    {
      ...TINY_SCENE.nodes[0],
      position: { x: 40, y: 60 },
      width: 208,
      height: 92,
    },
    {
      ...TINY_SCENE.nodes[1],
      position: { x: 360, y: 60 },
      width: 208,
      height: 92,
    },
  ],
  edges: [
    {
      ...TINY_SCENE.edges[0],
      path: "M 248 106 L 360 106",
      geometry: forwardGeometry,
      labelPoint: { x: 304, y: 106 },
      labelVisible: true,
    },
    {
      ...TINY_SCENE.edges[1],
      path: "M 360 106 L 248 106",
      geometry: { kind: "polyline" as const, points: [...forwardGeometry.points].reverse() },
      labelPoint: { x: 304, y: 106 },
      labelVisible: false,
    },
  ],
  bounds: { x: 16, y: 36, width: 576, height: 140 },
  layoutVersion: 1,
};
