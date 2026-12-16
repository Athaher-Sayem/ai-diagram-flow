export type ExampleId = "redis" | "websocket" | "ai-model";

export type ExampleTopic = {
  id: ExampleId;
  title: string;
  cardTitle: string;
  description: string;
  template: "architecture" | "sequence" | "pipeline";
  accent: string;
  index: string;
};

export const EXAMPLE_TOPICS: ExampleTopic[] = [
  {
    id: "redis",
    title: "How Redis caching works behind the scenes",
    cardTitle: "Redis caching",
    description:
      "Follow one request from REDIS_URL and the connection handshake to a cache hit, then a cache miss when Redis is down.",
    template: "architecture",
    accent: "#4CD6FF",
    index: "01",
  },
  {
    id: "websocket",
    title: "How a WebSocket connection works",
    cardTitle: "WebSocket",
    description:
      "Watch HTTP upgrade headers become one open connection that both sides can use at any time, and see how it recovers.",
    template: "sequence",
    accent: "#FFB454",
    index: "02",
  },
  {
    id: "ai-model",
    title: "How an AI model answers a prompt",
    cardTitle: "How an AI model answers",
    description:
      "Turn a prompt into tokens, vectors and probabilities, choose one token at a time, then repeat until it stops.",
    template: "pipeline",
    accent: "#5BE3A9",
    index: "03",
  },
];

export const SAMPLE_HISTORY = [
  {
    id: "demo-history-redis",
    topic: "Redis caching",
    template: "architecture",
    stepCount: 12,
    when: "Today",
    summary: "Read the URL · open connection · cache hit · Redis is down",
  },
  {
    id: "demo-history-websocket",
    topic: "WebSocket handshake",
    template: "sequence",
    stepCount: 8,
    when: "Yesterday",
    summary: "Upgrade headers · 101 Switching Protocols · ping and pong",
  },
  {
    id: "demo-history-http",
    topic: "What happens when you open a website",
    template: "architecture",
    stepCount: 9,
    when: "2 days ago",
    summary: "DNS lookup · TCP handshake · TLS · HTTP request · first paint",
  },
];
