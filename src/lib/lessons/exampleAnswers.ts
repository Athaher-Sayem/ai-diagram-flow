import type { ExampleId } from "@/lib/exampleTopics";
import type { LessonTurn } from "./types";

/**
 * Hand-written written answers for the three saved examples. They mirror the
 * storyboards step by step and link each section to its step ids.
 */
export const EXAMPLE_TURNS: Record<ExampleId, LessonTurn[]> = {
  redis: [
    {
      id: "example-redis-turn-1",
      question: null,
      followUps: [
        "What happens if two requests miss the cache at the same time?",
        "Why store the result in Redis instead of in app memory?",
        "How would you choose a good expiry time?",
      ],
      sections: [
        {
          id: "connection",
          heading: "Why Redis needs a URL, a connection, and a password check",
          stepIds: ["s1", "s2", "s3"],
          body: [
            "Redis is a separate server process, so your app has to be told where it lives. At startup the app reads a value such as `REDIS_URL` from its environment and passes it to the Redis client library. That single string carries the host, port, and password (or username and password). Keeping it in the environment lets the same code talk to a local Redis during development and a managed Redis server in production.",
            "",
            "The client library uses that URL to open a connection. Redis may ask for a password with an `AUTH` command; when the password is correct it replies `OK`. The app then keeps that connection open and reuses it for many requests, so it does not pay the connection cost on every cache lookup.",
          ].join("\n"),
        },
        {
          id: "middleware",
          heading: "Middleware runs before the route handler",
          stepIds: ["s4"],
          body: [
            "Caching only helps if the cache check runs before the expensive work. That is why the cache middleware is registered before the route handler: every matching request passes through the middleware first, and the handler only runs if the cache cannot answer.",
            "",
            "```js",
            "app.use(cacheMiddleware);",
            "app.get('/products/:id', productHandler);",
            "```",
            "",
            "If the order were reversed, the handler would already have queried the database by the time the cache check happened, so the cache would save no work.",
          ].join("\n"),
        },
        {
          id: "request",
          heading: "From request to cache key to a miss",
          stepIds: ["s5", "s6", "s7"],
          body: [
            "A browser asks for product 42 with `GET /products/42`. The request reaches the cache middleware first. The middleware turns that request into a predictable key, here `cache:/products/42`, so that reads and writes later point at the same entry.",
            "",
            "Next it asks Redis for that key. On the first request nothing is stored yet, so Redis returns `nil` — a miss. The app now knows it must fetch the real data before it can respond.",
            "",
            "```js",
            "const cached = await redis.get(key);",
            "if (cached) return res.json(JSON.parse(cached));",
            "next();",
            "```",
            "",
            "The highlighted lines show the branch that runs on a miss: `cached` is empty, so the middleware calls `next()` to continue to the handler.",
          ].join("\n"),
        },
        {
          id: "save-and-respond",
          heading: "A miss, a database read, a save, then a response",
          stepIds: ["s8", "s9", "s10"],
          body: [
            "Because the cache missed, the request continues to the route handler. The handler asks the database for product 42 and receives the row it needs.",
            "",
            "```sql",
            "SELECT id, name, price",
            "FROM products",
            "WHERE id = 42;",
            "```",
            "",
            "Before sending the response, the app stores the product JSON in Redis with an expiry time:",
            "",
            "```js",
            "await redis.set(key, JSON.stringify(product), { EX: 60 });",
            "```",
            "",
            "The 60-second expiry keeps stale data from living forever without manual cleanup. Finally the middleware sends `200 OK` with the product to the browser. The user gets data from this request; the cached copy is what makes the *next* request faster.",
          ].join("\n"),
        },
        {
          id: "cache-hit",
          heading: "The second request is a cache hit",
          stepIds: ["s11"],
          body: [
            "When the same `GET /products/42` arrives again while the entry is still inside its expiry window, the middleware builds the same key and asks Redis again. This time Redis returns the stored JSON.",
            "",
            "The middleware can answer immediately with `200 OK`. The route handler and database are never called, so the response is faster and the database does less work. That is the whole purpose of a cache: skip repeated work for common requests.",
          ].join("\n"),
        },
        {
          id: "failure-fallback",
          heading: "When Redis is down, fall back to the database",
          stepIds: ["s12"],
          body: [
            "A cache is an optimization, not the source of truth. If the connection to Redis fails, the `GET` throws an error. A careful app catches that error, logs it, and lets the request continue to the route handler so the database can still answer.",
            "",
            "```js",
            "try {",
            "  cached = await redis.get(key);",
            "} catch (error) {",
            "  // Log the problem, then fall back to the database",
            "}",
            "next();",
            "```",
            "",
            "The user still gets their data even though the cache is unavailable. Without that error handling, a Redis outage would turn a speed problem into a full outage.",
          ].join("\n"),
        },
      ],
    },
  ],

  websocket: [
    {
      id: "example-websocket-turn-1",
      question: null,
      followUps: [
        "How is a WebSocket different from Server-Sent Events?",
        "What does a reverse proxy need to allow WebSockets?",
        "How should reconnect backoff avoid hammering the server?",
      ],
      sections: [
        {
          id: "handshake",
          heading: "How an HTTP request becomes a WebSocket",
          stepIds: ["s1", "s2"],
          body: [
            "A WebSocket starts life as an ordinary HTTP request. The browser sends a `GET` and adds headers that ask for an upgrade:",
            "",
            "```http",
            "GET /chat HTTP/1.1",
            "Host: chat.example.test",
            "Upgrade: websocket",
            "Connection: Upgrade",
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
            "Sec-WebSocket-Version: 13",
            "```",
            "",
            "Starting with HTTP is practical: the first request looks familiar to servers, proxies, and firewalls. The `Upgrade: websocket` header is what tells the server that this is not a normal request.",
            "",
            "If the server agrees, it replies with status `101 Switching Protocols`, echoes the upgrade headers, and returns a `Sec-WebSocket-Accept` value derived from the client's key. From that moment the same TCP connection speaks WebSocket frames instead of HTTP request/response pairs.",
          ].join("\n"),
        },
        {
          id: "open-connection",
          heading: "One connection stays open",
          stepIds: ["s3"],
          body: [
            "After the upgrade, the connection stays open. There is no new handshake for every message. That is the key difference from polling with plain HTTP.",
            "",
            "| | HTTP polling | WebSocket |",
            "| --- | --- | --- |",
            "| Connection | A new request each time | One long-lived connection |",
            "| Who can send? | The client asks | Either side, at any time |",
            "| Fresh updates | Arrive on the next poll | Can be pushed immediately |",
            "",
            "The open connection is the resource that both sides share. It removes repeated handshake latency and lets the server send data the moment something happens.",
          ].join("\n"),
        },
        {
          id: "frames",
          heading: "Frames flow in both directions",
          stepIds: ["s4"],
          body: [
            "Messages travel as frames. A text frame carries a FIN bit saying it is the final fragment, an opcode identifying the kind of frame, and a payload. A minimal text frame for `hello` uses opcode `0x1` and a five-byte payload.",
            "",
            "Because frames are independent, the browser can send `hello` and the server can send `hi there` without waiting for a request/response turn. A chat server can push a new message to every connected client as soon as it is posted.",
          ].join("\n"),
        },
        {
          id: "keep-alive",
          heading: "Ping and pong keep the connection healthy",
          stepIds: ["s5"],
          body: [
            "Quiet connections are fragile. Home routers, mobile networks, and proxies may drop a connection that looks idle. WebSocket solves this with two control frames: `ping` (opcode `0x9`) and `pong` (opcode `0xA`).",
            "",
            "The server sends a small `ping`; the browser answers with `pong`. That exchange checks that both ends are still reachable. If no `pong` arrives, the sender can treat the peer as gone and close the dead connection instead of waiting forever.",
          ].join("\n"),
        },
        {
          id: "disconnect",
          heading: "When the connection drops, reconnect carefully",
          stepIds: ["s6", "s7"],
          body: [
            "A WebSocket does not reconnect by itself. A network change or server restart can break the TCP connection, which fires a `close` event on the client:",
            "",
            "```js",
            "socket.addEventListener('close', () => {",
            "  scheduleReconnect();",
            "});",
            "```",
            "",
            "The browser then reconnects by sending a fresh HTTP upgrade request and receiving a new `101 Switching Protocols` response. Waiting a short backoff delay before each attempt avoids hammering a server that is restarting or an unreliable network. Once the new connection is open, live updates resume without the user refreshing the page.",
          ].join("\n"),
        },
      ],
    },
  ],

  "ai-model": [
    {
      id: "example-ai-turn-1",
      question: null,
      followUps: [
        "What is a token embedding, in plain words?",
        "Why does sampling make answers less repetitive?",
        "How is fine-tuning different from pre-training?",
      ],
      sections: [
        {
          id: "tokens",
          heading: "From prompt to tokens and token IDs",
          stepIds: ["s1", "s2", "s3"],
          body: [
            "You type a prompt such as “Why do tides happen?”, but the model does not read letters directly. First the **tokenizer** splits the text into tokens — pieces that can be whole words, parts of words, or punctuation. For this prompt the tokens are `Why`, `do`, `tides`, `happen`, and `?`.",
            "",
            "Each token is replaced by its integer ID from the tokenizer's fixed vocabulary. The IDs in the diagram are **illustrative**; real tokenizers use their own tables and may split the same sentence differently. From here on, the model works with a short list of numbers rather than raw text.",
          ].join("\n"),
        },
        {
          id: "embeddings",
          heading: "Embeddings add meaning and position",
          stepIds: ["s4"],
          body: [
            "Every token ID is used as a lookup into an **embedding** table, which returns a vector: a list of numbers that encodes learned information about that token. A position signal is added to each vector so that the model can tell word order apart — “dog bites man” and “man bites dog” contain the same tokens in a different order.",
            "",
            "The vectors shown in the diagram are illustrative numbers, not real model values. Real hidden sizes are much larger, but the idea is the same: meaning and order become lists of numbers that the next layers can process.",
          ].join("\n"),
        },
        {
          id: "attention",
          heading: "Attention lets tokens share context",
          stepIds: ["s5"],
          body: [
            "Inside each transformer layer, **attention** lets every token look at other tokens in the prompt and pull in the context it needs. The diagram's 4×4 heatmap is an illustrative picture of those weights: rows are the token doing the looking, columns are the token being looked at. A word like “tides” can give extra weight to “Why” and “happen” so its representation reflects the whole question.",
            "",
            "Real transformers repeat this across many attention heads and many layers, so the final vectors encode rich, context-dependent meaning for every position.",
          ].join("\n"),
        },
        {
          id: "next-token",
          heading: "The model scores every possible next token, then samples one",
          stepIds: ["s6", "s7"],
          body: [
            "The last layer produces a score for every token in the vocabulary. A **softmax** turns those raw scores into probabilities that add up to 100%. In the illustrative example, the next token after “Why do tides happen?” is `Because` with 42%, `They` with 21%, `The` with 17%, `Water` with 11%, and other tokens sharing the rest.",
            "",
            "The **sampler** draws one token using those probabilities. It does not always pick the highest-scoring token; sampling adds variety. Always choosing the top token would make every answer sound stiff and might repeat the same phrasing forever.",
          ].join("\n"),
        },
        {
          id: "generation-loop",
          heading: "Append the chosen token and repeat until a stop condition",
          stepIds: ["s8", "s9"],
          body: [
            "The chosen token, `Because`, is appended to the response and becomes part of the input. The longer sequence goes back through the model, which predicts the next token using everything written so far. That is why the text stays coherent as it grows.",
            "",
            "The loop ends when the model emits a **stop token** such as `<|end|>` or when it reaches a maximum length. Without a stop condition, generation would keep producing tokens and never return control to the app. The finished answer in the diagram is an illustrative example of tokenized output.",
          ].join("\n"),
        },
        {
          id: "training",
          heading: "Training is a separate loop",
          stepIds: ["s10", "s11", "s12"],
          body: [
            "Everything described so far is the forward pass used when you chat. The weights that make those predictions useful were learned earlier, during **training**.",
            "",
            "Training runs a different loop: predict the next token, compare the prediction with the correct next token, measure the error, and adjust each weight slightly in the direction that reduces the loss. Repeating this over many batches of text lowers the loss curve — the diagram's falling curve is illustrative, not a real measurement.",
            "",
            "| | Training | Answering |",
            "| --- | --- | --- |",
            "| Goal | Reduce prediction error | Produce the next token |",
            "| Weights | Updated after each batch | Frozen, only read |",
            "| Loop | Many passes over training data | One forward pass per token |",
            "| Cost | Large, done ahead of time | Smaller, runs on each request |",
            "",
            "When you send a prompt, the model skips weight updates entirely. It reuses the weights training produced and simply repeats the forward token loop until the stop condition is met.",
          ].join("\n"),
        },
      ],
    },
  ],
};
