import type { LayoutOverride } from "../layout";
import type { Scene } from "../schema";

/**
 * Hand-built Redis caching storyboard. It follows the 12-step table in the
 * project brief, including the exact cache-miss step and the fallback when
 * Redis is unavailable. Played offline from saved data.
 */
export const redisScene = {
  title: "How Redis caching works behind the scenes",
  template: "architecture",
  nodes: [
    { id: "env", kind: "data", label: ".env", role: "Holds REDIS_URL" },
    {
      id: "client",
      kind: "service",
      label: "Redis client",
      role: "Opens one shared connection",
    },
    { id: "browser", kind: "client", label: "Browser", role: "Sends the product request" },
    {
      id: "middleware",
      kind: "middleware",
      label: "Cache middleware",
      role: "Checks Redis before the handler",
    },
    { id: "redis", kind: "cache", label: "Redis", role: "Stores cached values with a TTL" },
    {
      id: "handler",
      kind: "server",
      label: "Route handler",
      role: "Loads the product from the database",
    },
    {
      id: "database",
      kind: "database",
      label: "Database",
      role: "Source of truth for products",
    },
  ],
  edges: [
    { id: "env-to-client", from: "env", to: "client", label: "REDIS_URL" },
    { id: "client-to-redis", from: "client", to: "redis", label: "connect" },
    { id: "redis-to-client", from: "redis", to: "client" },
    { id: "browser-to-mw", from: "browser", to: "middleware" },
    { id: "mw-to-browser", from: "middleware", to: "browser" },
    { id: "mw-to-redis", from: "middleware", to: "redis", label: "cache lookup" },
    { id: "redis-to-mw", from: "redis", to: "middleware" },
    { id: "mw-to-handler", from: "middleware", to: "handler", label: "next()" },
    { id: "handler-to-mw", from: "handler", to: "middleware" },
    { id: "handler-to-db", from: "handler", to: "database", label: "SQL" },
    { id: "db-to-handler", from: "database", to: "handler" },
  ],
  steps: [
    {
      id: "s1",
      title: "Read the Redis URL",
      narration:
        "At startup, the app reads REDIS_URL from its environment and hands it to the Redis client.",
      why: "The app cannot guess the host, port, or password Redis needs, so configuration is passed in from outside the code.",
      activeNodes: ["env", "client"],
      packets: [{ edge: "env-to-client", label: "REDIS_URL", type: "request" }],
      visual: {
        type: "headers",
        title: "Environment · example",
        startLine: "REDIS_URL=redis://cache:6379",
        rows: [
          { name: "Host", value: "cache" },
          { name: "Port", value: "6379" },
        ],
        note: "Example value — never commit real credentials.",
      },
      code: {
        file: "redis.js",
        language: "js",
        source: "const client = createClient({\n  url: process.env.REDIS_URL,\n});",
        highlight: [2],
      },
      answerSection: "connection",
    },
    {
      id: "s2",
      title: "Open connection",
      narration: "The client library uses that URL to open a connection to Redis.",
      why: "One open connection can be reused by many requests, so the app avoids paying the connection cost every time.",
      activeNodes: ["client", "redis"],
      packets: [{ edge: "client-to-redis", label: "connect()", type: "request" }],
      code: {
        file: "redis.js",
        language: "js",
        source: "await client.connect();",
        highlight: [1],
      },
      answerSection: "connection",
    },
    {
      id: "s3",
      title: "Check password",
      narration:
        "Redis asks for the password, and the client answers with AUTH. A green OK means the connection is allowed.",
      why: "Requiring a password stops strangers who can reach the Redis port from reading or changing your data.",
      activeNodes: ["client", "redis"],
      packets: [
        { edge: "client-to-redis", label: "AUTH password", type: "request" },
        { edge: "redis-to-client", label: "OK", type: "success" },
      ],
      visual: {
        type: "headers",
        title: "Redis handshake · example",
        rows: [
          { name: "Command", value: "AUTH <password>" },
          { name: "Reply", value: "OK" },
        ],
        note: "The password is checked before any cache commands are accepted.",
      },
      answerSection: "connection",
    },
    {
      id: "s4",
      title: "Add middleware",
      narration:
        "The cache middleware is registered before the route handler, so it sees matching requests first.",
      why: "The cache must be checked before the handler runs; otherwise the expensive database work has already happened.",
      activeNodes: ["middleware", "handler"],
      code: {
        file: "server.js",
        language: "js",
        source:
          "app.use(cacheMiddleware);\napp.get('/products/:id', productHandler);",
        highlight: [1],
      },
      answerSection: "middleware",
    },
    {
      id: "s5",
      title: "Request arrives",
      narration:
        "A browser asks for product 42, and the request reaches the cache middleware first.",
      why: "A request starts the cache check, so the middleware needs the method and path before the handler runs.",
      activeNodes: ["browser", "middleware"],
      packets: [
        { edge: "browser-to-mw", label: "GET /products/42", type: "request" },
      ],
      answerSection: "request",
    },
    {
      id: "s6",
      title: "Build the key",
      narration:
        "The middleware builds a key from the request: cache:/products/42. It will use the same key to read and write the cache.",
      why: "The same request must always produce the same key, so a later lookup finds the value saved earlier.",
      activeNodes: ["middleware"],
      visual: {
        type: "headers",
        title: "Cache key card · example",
        startLine: "cache:/products/42",
        rows: [
          { name: "Method", value: "GET" },
          { name: "Path", value: "/products/42" },
        ],
        note: "Example key built from the method and path.",
      },
      code: {
        file: "cache.js",
        language: "js",
        source: "const key = 'cache:' + req.path;",
        highlight: [1],
      },
      answerSection: "request",
    },
    {
      id: "s7",
      title: "Cache miss",
      narration: "Redis has no value for this key, so it returns nil.",
      why: "The app must know the data is not cached before asking the database.",
      activeNodes: ["middleware", "redis"],
      packet: { edge: "redis-to-mw", label: "nil (miss)", type: "response" },
      visual: {
        type: "kv",
        title: "Redis · cache:/products/42",
        entries: [],
        note: "Miss — nothing is stored under this key yet.",
      },
      code: {
        file: "cache.js",
        language: "js",
        source:
          "const cached = await redis.get(key);\nif (cached) return res.json(JSON.parse(cached));\nnext();",
        highlight: [1, 3],
      },
      answerSection: "request",
    },
    {
      id: "s8",
      title: "Ask database",
      narration:
        "The miss lets the request continue through the route handler, which asks the database for product 42.",
      why: "The database holds the original product data that the cache does not have yet.",
      activeNodes: ["middleware", "handler", "database"],
      packets: [
        { edge: "mw-to-handler", label: "next()", type: "request" },
        { edge: "handler-to-db", label: "SELECT product 42", type: "request" },
        { edge: "db-to-handler", label: "product row", type: "response" },
      ],
      code: {
        file: "products.sql",
        language: "sql",
        source: "SELECT id, name, price\nFROM products\nWHERE id = 42;",
        highlight: [3],
      },
      answerSection: "save-and-respond",
    },
    {
      id: "s9",
      title: "Save result",
      narration:
        "Before responding, the app saves the product JSON in Redis with a 60-second expiry time.",
      why: "Expiry stops old data from staying forever, and the next matching request can skip the database.",
      activeNodes: ["middleware", "redis"],
      packets: [
        { edge: "mw-to-redis", label: "SET key EX 60", type: "request" },
        { edge: "redis-to-mw", label: "OK", type: "success" },
      ],
      visual: {
        type: "kv",
        title: "Redis · after SET",
        entries: [
          {
            key: "cache:/products/42",
            value: "product 42 JSON",
            ttlSeconds: 60,
            status: "stored",
          },
        ],
        note: "Example TTL — the countdown follows playback time.",
      },
      code: {
        file: "cache.js",
        language: "js",
        source: "await redis.set(key, JSON.stringify(product), {\n  EX: 60,\n});",
        highlight: [1, 2],
      },
      answerSection: "save-and-respond",
    },
    {
      id: "s10",
      title: "Respond",
      narration: "The middleware sends 200 OK with the product JSON to the browser.",
      why: "The user gets the data from this request; caching only changes what happens on the next one.",
      activeNodes: ["middleware", "browser"],
      packets: [
        { edge: "mw-to-browser", label: "200 OK + product", type: "response" },
      ],
      code: {
        file: "products.js",
        language: "js",
        source: "res.json(product);",
        highlight: [1],
      },
      answerSection: "save-and-respond",
    },
    {
      id: "s11",
      title: "Cache hit",
      narration:
        "The same request arrives again. Redis returns the stored value, so the handler and database are not touched.",
      why: "A cache hit is faster and saves database work, because no row has to be fetched or rebuilt.",
      activeNodes: ["browser", "middleware", "redis"],
      packets: [
        { edge: "browser-to-mw", label: "GET /products/42 again", type: "request" },
        { edge: "mw-to-redis", label: "GET cached product", type: "request" },
        { edge: "redis-to-mw", label: "cached product JSON", type: "response" },
        { edge: "mw-to-browser", label: "200 OK from cache", type: "response" },
      ],
      visual: {
        type: "kv",
        title: "Redis · cache hit",
        entries: [
          {
            key: "cache:/products/42",
            value: "product 42 JSON",
            ttlSeconds: 60,
            status: "hit",
          },
        ],
        note: "Example cache entry — still inside its 60-second TTL.",
      },
      code: {
        file: "cache.js",
        language: "js",
        source:
          "const cached = await redis.get(key);\nif (cached) return res.json(JSON.parse(cached));",
        highlight: [1, 2],
      },
      answerSection: "cache-hit",
    },
    {
      id: "s12",
      title: "Redis is down",
      narration:
        "The GET to Redis fails. The middleware catches the error and lets the request fall back to the database.",
      why: "A cache is an optional speed boost, so catching its errors keeps a Redis outage from becoming a full outage.",
      activeNodes: ["redis", "middleware", "handler", "database"],
      packets: [
        { edge: "redis-to-mw", label: "GET failed", type: "error" },
        { edge: "mw-to-handler", label: "fallback to DB", type: "request" },
        { edge: "handler-to-db", label: "SELECT product 42", type: "request" },
      ],
      failedNodes: ["redis"],
      failedEdges: ["redis-to-mw"],
      visual: {
        type: "kv",
        title: "Redis · connection error",
        entries: [
          {
            key: "cache:/products/42",
            value: "unavailable",
            status: "error",
          },
        ],
        note: "Example failure — the request still completes through the database.",
      },
      code: {
        file: "cache.js",
        language: "js",
        source:
          "try {\n  cached = await redis.get(key);\n} catch (error) {\n  // Log the problem, then fall back\n}\nnext();",
        highlight: [4, 6],
      },
      answerSection: "failure-fallback",
    },
  ],
} satisfies Scene;

/**
 * Top-left coordinates matching the layout sketch in the brief. Opposite
 * directions share one curve and are reversed automatically by the layout.
 */
export const redisLayoutOverride: LayoutOverride = {
  positions: {
    env: { x: 20, y: 10 },
    client: { x: 20, y: 140 },
    browser: { x: 20, y: 360 },
    middleware: { x: 320, y: 280 },
    redis: { x: 690, y: 70 },
    handler: { x: 320, y: 450 },
    database: { x: 690, y: 440 },
  },
  routes: {
    "env-to-client": {
      kind: "polyline",
      points: [
        { x: 124, y: 102 },
        { x: 124, y: 140 },
      ],
    },
    "client-to-redis": {
      kind: "polyline",
      points: [
        { x: 228, y: 186 },
        { x: 560, y: 186 },
        { x: 560, y: 116 },
        { x: 690, y: 116 },
      ],
    },
    "browser-to-mw": {
      kind: "polyline",
      points: [
        { x: 228, y: 406 },
        { x: 274, y: 406 },
        { x: 274, y: 326 },
        { x: 320, y: 326 },
      ],
    },
    "mw-to-redis": {
      kind: "polyline",
      points: [
        { x: 528, y: 340 },
        { x: 610, y: 340 },
        { x: 610, y: 144 },
        { x: 690, y: 144 },
      ],
    },
    "mw-to-handler": {
      kind: "polyline",
      points: [
        { x: 424, y: 372 },
        { x: 424, y: 450 },
      ],
    },
    "handler-to-db": {
      kind: "polyline",
      points: [
        { x: 528, y: 496 },
        { x: 600, y: 496 },
        { x: 600, y: 486 },
        { x: 690, y: 486 },
      ],
    },
  },
};
