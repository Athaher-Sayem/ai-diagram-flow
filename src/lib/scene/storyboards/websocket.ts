import type { Scene } from "../schema";

/**
 * Hand-built WebSocket storyboard (sequence template). It starts with an HTTP
 * upgrade request, shows the 101 response, an open two-way connection, frames,
 * ping/pong, a dropped connection, and a reconnect.
 */
export const websocketScene = {
  title: "How a WebSocket connection works",
  template: "sequence",
  nodes: [
    {
      id: "browser",
      kind: "client",
      label: "Browser",
      role: "Starts with an ordinary HTTP request",
    },
    {
      id: "connection",
      kind: "process",
      label: "Open connection",
      role: "One long-lived TCP pipe",
    },
    {
      id: "server",
      kind: "server",
      label: "WebSocket server",
      role: "Accepts the upgrade and speaks frames",
    },
  ],
  edges: [
    { id: "browser-to-server", from: "browser", to: "server", label: "upgrade & frames" },
    { id: "server-to-browser", from: "server", to: "browser", label: "101 & frames" },
  ],
  steps: [
    {
      id: "s1",
      title: "Ask for an upgrade",
      narration:
        "The browser starts with a normal HTTP GET and adds headers that ask the server to upgrade the connection to WebSocket.",
      why: "WebSocket reuses HTTP for the first handshake, so it can pass through existing web servers and proxies.",
      activeNodes: ["browser", "server"],
      packets: [{ edge: "browser-to-server", label: "GET /chat HTTP/1.1", type: "request" }],
      visual: {
        type: "headers",
        title: "Upgrade request · example",
        startLine: "GET /chat HTTP/1.1",
        rows: [
          { name: "Host", value: "chat.example.test" },
          { name: "Upgrade", value: "websocket" },
          { name: "Connection", value: "Upgrade" },
          { name: "Sec-WebSocket-Key", value: "dGhlIHNhbXBsZSBub25jZQ==" },
          { name: "Sec-WebSocket-Version", value: "13" },
        ],
        note: "Example handshake. The key is a random value the client picks.",
      },
      answerSection: "handshake",
    },
    {
      id: "s2",
      title: "Switch protocols",
      narration:
        "If the server agrees, it replies 101 Switching Protocols. Both sides now speak WebSocket frames instead of HTTP request/response pairs.",
      why: "The 101 response is the exact moment the same TCP connection changes its rules.",
      activeNodes: ["browser", "server"],
      packets: [
        { edge: "server-to-browser", label: "101 Switching Protocols", type: "response" },
      ],
      visual: {
        type: "headers",
        title: "Upgrade response · example",
        startLine: "HTTP/1.1 101 Switching Protocols",
        rows: [
          { name: "Upgrade", value: "websocket" },
          { name: "Connection", value: "Upgrade" },
          { name: "Sec-WebSocket-Accept", value: "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=" },
        ],
        note: "Example response derived from the client's key.",
      },
      answerSection: "handshake",
    },
    {
      id: "s3",
      title: "One connection stays open",
      narration:
        "The TCP connection stays open. There is no new handshake for each message, and the connection node sits between both sides.",
      why: "Keeping one connection open removes repeated handshake latency and lets the server push updates.",
      activeNodes: ["browser", "connection", "server"],
      visual: {
        type: "comparison",
        title: "HTTP polling vs. an open WebSocket",
        columns: ["HTTP polling", "WebSocket"],
        rows: [
          { label: "Connection", cells: ["New request each time", "One stays open"] },
          { label: "Who can send?", cells: ["Client asks", "Either side, any time"] },
          { label: "Fresh updates", cells: ["After the next poll", "Pushed immediately"] },
        ],
        note: "Connection styles compared.",
      },
      answerSection: "open-connection",
    },
    {
      id: "s4",
      title: "Frames flow both ways",
      narration:
        "Both sides can send a message at any time. Each message travels as a lightweight frame, and neither side has to wait for a request first.",
      why: "Independent frames let a chat server push a new message the moment another person sends it.",
      activeNodes: ["browser", "server"],
      packets: [
        { edge: "browser-to-server", label: "TEXT frame: hello", type: "request" },
        { edge: "server-to-browser", label: "TEXT frame: hi there", type: "response" },
      ],
      visual: {
        type: "headers",
        title: "A text frame · example",
        startLine: "hello",
        rows: [
          { name: "FIN", value: "1 — final fragment" },
          { name: "Opcode", value: "0x1 — text" },
          { name: "Payload", value: "hello (5 bytes)" },
        ],
        note: "Simplified view — masking and length fields are omitted.",
      },
      answerSection: "frames",
    },
    {
      id: "s5",
      title: "Ping and pong keep it alive",
      narration:
        "The server sends a small ping frame, and the browser answers with pong. This checks that both ends are still reachable.",
      why: "Idle connections can be dropped by networks or proxies, and ping/pong notices a dead peer before users do.",
      activeNodes: ["browser", "connection", "server"],
      packets: [
        { edge: "server-to-browser", label: "ping", type: "request" },
        { edge: "browser-to-server", label: "pong", type: "success" },
      ],
      visual: {
        type: "headers",
        title: "Control frames · example",
        rows: [
          { name: "Opcode 0x9", value: "Ping — asks for a reply" },
          { name: "Opcode 0xA", value: "Pong — replies to a ping" },
        ],
        note: "Control frames can carry a small payload of their own.",
      },
      answerSection: "keep-alive",
    },
    {
      id: "s6",
      title: "The connection drops",
      narration:
        "A network change or server restart can break the TCP connection. The open connection node turns red, and the socket closes.",
      why: "A WebSocket does not come back by itself, so the app has to notice the close event and decide what to do.",
      activeNodes: ["browser", "connection", "server"],
      packets: [{ edge: "server-to-browser", label: "connection lost", type: "error" }],
      failedNodes: ["connection"],
      code: {
        file: "chat-client.js",
        language: "js",
        source:
          "socket.addEventListener('close', () => {\n  scheduleReconnect();\n});",
        highlight: [2],
      },
      answerSection: "disconnect",
    },
    {
      id: "s7",
      title: "The browser reconnects",
      narration:
        "The browser opens a new connection with a fresh upgrade request. After a short backoff delay, the server accepts and live updates resume.",
      why: "Reconnecting with backoff restores the live session without making the user refresh the page.",
      activeNodes: ["browser", "connection", "server"],
      packets: [
        { edge: "browser-to-server", label: "reconnect (new GET)", type: "request" },
        { edge: "server-to-browser", label: "101 Switching Protocols", type: "success" },
      ],
      visual: {
        type: "headers",
        title: "Reconnect · example",
        startLine: "GET /chat HTTP/1.1",
        rows: [
          { name: "Upgrade", value: "websocket" },
          { name: "Sec-WebSocket-Key", value: "a-new-random-key" },
        ],
        note: "A reconnect starts with a fresh handshake.",
      },
      answerSection: "disconnect",
    },
  ],
} satisfies Scene;
