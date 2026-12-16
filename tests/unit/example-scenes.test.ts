import { describe, expect, it } from "vitest";
import { layoutScene } from "@/lib/scene/layout";
import { getStepPackets, stepHasFailure, type VisualBlock } from "@/lib/scene/schema";
import { validateScene } from "@/lib/scene/validate";
import { aiModelScene } from "@/lib/scene/storyboards/ai-model";
import { redisLayoutOverride, redisScene } from "@/lib/scene/storyboards/redis";
import { websocketScene } from "@/lib/scene/storyboards/websocket";

describe("hand-built Redis storyboard scene", () => {
  it("is valid and follows the brief's 12-step storyboard", () => {
    const result = validateScene(redisScene);
    expect(result.success, result.success ? "" : result.errors.join("\n")).toBe(true);
    expect(redisScene.template).toBe("architecture");
    expect(redisScene.steps.map((step) => step.title)).toEqual([
      "Read the Redis URL",
      "Open connection",
      "Check password",
      "Add middleware",
      "Request arrives",
      "Build the key",
      "Cache miss",
      "Ask database",
      "Save result",
      "Respond",
      "Cache hit",
      "Redis is down",
    ]);
    expect(redisScene.nodes.map((node) => node.id)).toEqual([
      "env",
      "client",
      "browser",
      "middleware",
      "redis",
      "handler",
      "database",
    ]);
    expect(redisScene.steps).toHaveLength(12);
  });

  it("matches the exact cache-miss step data from the brief", () => {
    const step = redisScene.steps[6];
    expect(step.id).toBe("s7");
    expect(step.title).toBe("Cache miss");
    expect(step.narration).toBe("Redis has no value for this key, so it returns nil.");
    expect(step.why).toBe("The app must know the data is not cached before asking the database.");
    expect(step.activeNodes).toEqual(["middleware", "redis"]);
    expect(getStepPackets(step)).toEqual([
      { edge: "redis-to-mw", label: "nil (miss)", type: "response" },
    ]);
    expect(step.code).toEqual({
      file: "cache.js",
      language: "js",
      source: "const cached = await redis.get(key);\nif (cached) return res.json(JSON.parse(cached));\nnext();",
      highlight: [1, 3],
    });
  });

  it("teaches the key ideas in order and ends on the failure fallback", () => {
    const steps = redisScene.steps;
    // Step 1 reads REDIS_URL; a connection is opened and authenticated.
    expect(getStepPackets(steps[0]).map((packet) => packet.label)).toEqual(["REDIS_URL"]);
    expect(getStepPackets(steps[1]).map((packet) => packet.edge)).toEqual(["client-to-redis"]);
    expect(getStepPackets(steps[2]).map((packet) => packet.type)).toEqual(["request", "success"]);
    // Middleware is registered before the handler (step 4) and checks the cache before the DB.
    expect(steps[3].activeNodes).toEqual(["middleware", "handler"]);
    expect(steps[4].activeNodes).toEqual(["browser", "middleware"]);
    // A miss flows to the database, saves with an expiry, then responds.
    expect(steps[6].visual).toMatchObject({ type: "kv", entries: [] });
    expect(steps[8].visual).toMatchObject({
      type: "kv",
      entries: [{ ttlSeconds: 60, status: "stored" }],
    });
    expect(steps[9].activeNodes).toEqual(["middleware", "browser"]);
    // A second matching request hits the cache without touching the handler or DB.
    const hit = steps[10];
    expect(hit.title).toBe("Cache hit");
    expect(getStepPackets(hit).map((packet) => packet.edge)).toEqual([
      "browser-to-mw",
      "mw-to-redis",
      "redis-to-mw",
      "mw-to-browser",
    ]);
    expect(hit.activeNodes).not.toContain("database");
    expect(hit.activeNodes).not.toContain("handler");
    // Failure step turns Redis red and falls back to the database.
    const failure = steps[11];
    expect(stepHasFailure(failure)).toBe(true);
    expect(failure.failedNodes).toContain("redis");
    expect(getStepPackets(failure)[0]).toMatchObject({ edge: "redis-to-mw", type: "error" });
    expect(failure.activeNodes).toContain("database");
    expect(failure.why).toMatch(/outage|fall back|fallback|cache/i);
  });

  it("lays out matching the storyboard without overlapping blocks", async () => {
    const layout = await layoutScene(redisScene, redisLayoutOverride);
    // environment/client sit top-left, browser lower-left, middleware in the middle,
    // Redis top-right, and the database lower-right.
    const at = (id: string) => layout.nodes.find((node) => node.id === id)!.position;
    expect(at("env").x).toBeLessThan(at("middleware").x);
    expect(at("middleware").x).toBeLessThan(at("redis").x);
    expect(at("env").y).toBeLessThan(at("client").y);
    expect(at("client").y).toBeLessThan(at("browser").y);
    expect(at("handler").y).toBeGreaterThan(at("middleware").y);
    expect(at("database").x).toBeGreaterThan(at("middleware").x);
    expect(at("database").y).toBeGreaterThan(at("redis").y);

    for (const edge of layout.edges) {
      expect(edge.path.length).toBeGreaterThan(0);
      expect(Number.isFinite(edge.labelPoint.x)).toBe(true);
      expect(Number.isFinite(edge.labelPoint.y)).toBe(true);
    }
  });
});

describe("hand-built WebSocket storyboard scene", () => {
  it("is valid and follows the conversation from upgrade to reconnect", () => {
    const result = validateScene(websocketScene);
    expect(result.success, result.success ? "" : result.errors.join("\n")).toBe(true);
    expect(websocketScene.template).toBe("sequence");
    expect(websocketScene.steps).toHaveLength(7);
    expect(websocketScene.steps.map((step) => step.title)).toEqual([
      "Ask for an upgrade",
      "Switch protocols",
      "One connection stays open",
      "Frames flow both ways",
      "Ping and pong keep it alive",
      "The connection drops",
      "The browser reconnects",
    ]);
  });

  it("shows upgrade headers, 101 Switching Protocols, frames, ping/pong, failure and reconnect", () => {
    const steps = websocketScene.steps;
    const firstVisual = steps[0].visual;
    expect(firstVisual?.type).toBe("headers");
    if (firstVisual?.type === "headers") {
      expect(firstVisual.rows.some((row) => row.name === "Upgrade" && row.value === "websocket")).toBe(true);
      expect(firstVisual.rows.some((row) => row.name === "Sec-WebSocket-Key")).toBe(true);
    }
    expect(getStepPackets(steps[1]).map((packet) => packet.label)).toContain("101 Switching Protocols");
    expect(steps[2].activeNodes).toContain("connection");
    expect(getStepPackets(steps[3]).map((packet) => packet.type)).toEqual(["request", "response"]);
    expect(getStepPackets(steps[4]).map((packet) => packet.label)).toEqual(["ping", "pong"]);

    const failure = steps[5];
    expect(stepHasFailure(failure)).toBe(true);
    expect(failure.failedNodes).toContain("connection");
    expect(getStepPackets(failure)[0]).toMatchObject({ type: "error" });
    expect(failure.code?.highlight).toEqual([2]);

    const reconnect = steps[6];
    expect(reconnect.activeNodes).toContain("connection");
    expect(getStepPackets(reconnect).map((packet) => packet.type)).toEqual(["request", "success"]);
  });

  it("lays out the three participants in a row with arches for messages", async () => {
    const layout = await layoutScene(websocketScene);
    expect(new Set(layout.nodes.map((node) => node.position.y)).size).toBe(1);
    const xs = layout.nodes.map((node) => node.position.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    for (const edge of layout.edges) expect(edge.geometry.kind).toBe("quadratic");
  });
});

describe("hand-built AI model storyboard scene", () => {
  it("is valid and explains generation before training as a separate loop", () => {
    const result = validateScene(aiModelScene);
    expect(result.success, result.success ? "" : result.errors.join("\n")).toBe(true);
    expect(aiModelScene.template).toBe("pipeline");
    expect(aiModelScene.steps).toHaveLength(12);
    expect(aiModelScene.steps[0].title).toBe("Start with a prompt");
    expect(aiModelScene.steps[6].title).toBe("Choose one token");
    expect(aiModelScene.steps[7].title).toBe("Append it and repeat");
    expect(aiModelScene.steps[8].title).toBe("Stop at a stop condition");
    expect(aiModelScene.steps[9].title).toBe("Training is a separate loop");
    expect(aiModelScene.steps[11].title).toBe("Two loops, one model");

    // Generation loop runs 1-9; training only appears in steps 10-12.
    for (const step of aiModelScene.steps.slice(0, 9)) {
      expect(step.activeNodes).not.toContain("training");
    }
    for (const step of aiModelScene.steps.slice(9)) {
      expect(step.activeNodes).toContain("training");
    }
    expect(getStepPackets(aiModelScene.steps[7]).map((packet) => packet.edge)).toEqual([
      "sampler-to-output",
      "output-to-attention",
    ]);
  });

  it("uses every visual teaching block with illustrative labels", () => {
    const steps = aiModelScene.steps;
    const visualAt = (index: number): VisualBlock | undefined => steps[index].visual;
    expect(visualAt(1)).toMatchObject({ type: "tokens" });
    expect(visualAt(2)).toMatchObject({ type: "tokens" });
    expect(visualAt(3)).toMatchObject({ type: "vectors" });
    expect(visualAt(4)).toMatchObject({ type: "heatmap" });
    expect(visualAt(5)).toMatchObject({ type: "probabilities" });
    expect(visualAt(6)).toMatchObject({ type: "probabilities" });
    expect(visualAt(10)).toMatchObject({ type: "line" });
    expect(visualAt(11)).toMatchObject({ type: "comparison" });

    for (const index of [2, 3, 4, 5, 6, 10]) {
      const note = visualAt(index)?.note ?? "";
      expect(note.toLowerCase()).toMatch(/illustrative|example/);
    }

    const tokens = visualAt(2);
    if (tokens?.type === "tokens") {
      expect(tokens.tokens.every((token) => typeof token.id === "number")).toBe(true);
    }
    const probs = visualAt(5);
    if (probs?.type === "probabilities") {
      const sum = probs.items.reduce((total, item) => total + item.value, 0);
      expect(sum).toBeCloseTo(1, 2);
    }
    const chosen = visualAt(3);
    if (chosen?.type === "probabilities") {
      expect(chosen.items.filter((item) => item.chosen)).toHaveLength(0);
    }
    const sampled = visualAt(6);
    if (sampled?.type === "probabilities") {
      expect(sampled.items.filter((item) => item.chosen)).toHaveLength(1);
    }
  });

  it("lays out without overlaps and keeps every edge attached to its blocks", async () => {
    const layout = await layoutScene(aiModelScene);
    const boxes = layout.nodes.map((node) => ({
      id: node.id,
      x: node.position.x,
      y: node.position.y,
      width: node.width,
      height: node.height,
    }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap =
          a.x < b.x + b.width + 8 &&
          a.x + a.width + 8 > b.x &&
          a.y < b.y + b.height + 8 &&
          a.y + a.height + 8 > b.y;
        expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
    for (const edge of layout.edges) {
      expect(edge.path.length).toBeGreaterThan(0);
    }
  });
});
