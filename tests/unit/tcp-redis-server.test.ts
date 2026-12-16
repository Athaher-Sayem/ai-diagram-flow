// @vitest-environment node
import net from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  encodeRespCommand,
  parseRedisUrl,
  parseRespReply,
  TcpRedisKeyValueStore,
} from "@/lib/cache/tcp-redis";

type FakeRedis = {
  port: number;
  commands: string[][];
  data: Map<string, string>;
  counts: Map<string, number>;
  expiry: Map<string, string>;
  close: () => Promise<void>;
  failNextGet: boolean;
};

/** Tiny in-process RESP2 server so the TCP client is exercised without Docker. */
async function startFakeRedis(): Promise<FakeRedis> {
  const state: FakeRedis = {
    port: 0,
    commands: [],
    data: new Map(),
    counts: new Map(),
    expiry: new Map(),
    failNextGet: false,
    close: async () => undefined,
  };

  const server = net.createServer((socket) => {
    let buffer: Buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        while (true) {
          const parsed = parseRespReply(buffer, 0);
          if (!parsed) break;
          buffer = buffer.subarray(parsed.nextOffset);
          const command = parsed.value as string[];
          state.commands.push(command);
          const name = command[0]?.toUpperCase();
          if (name === "AUTH") {
            socket.write("+OK\r\n");
          } else if (name === "SELECT") {
            socket.write("+OK\r\n");
          } else if (name === "GET") {
            if (state.failNextGet) {
              state.failNextGet = false;
              socket.write("-ERR simulated failure\r\n");
              continue;
            }
            const value = state.data.get(command[1]);
            socket.write(
              value === undefined
                ? "$-1\r\n"
                : `$${Buffer.byteLength(value, "utf8")}\r\n${value}\r\n`,
            );
          } else if (name === "SET") {
            state.data.set(command[1], command[2]);
            const exIndex = command.findIndex((part) => part.toUpperCase() === "EX");
            if (exIndex !== -1) state.expiry.set(command[1], command[exIndex + 1]);
            socket.write("+OK\r\n");
          } else if (name === "INCR") {
            const next = (state.counts.get(command[1]) ?? 0) + 1;
            state.counts.set(command[1], next);
            socket.write(`:${next}\r\n`);
          } else if (name === "EXPIRE") {
            state.expiry.set(command[1], command[2]);
            socket.write(":1\r\n");
          } else if (name === "TTL") {
            const ttl = state.expiry.get(command[1]);
            socket.write(`:${ttl === undefined ? -1 : Number(ttl)}\r\n`);
          } else {
            socket.write("-ERR unknown command\r\n");
          }
        }
      } catch {
        socket.write("-ERR parse error\r\n");
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  state.port = (server.address() as AddressInfo).port;
  state.close = () =>
    new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return state;
}

const servers: FakeRedis[] = [];

afterEach(async () => {
  while (servers.length) {
    const server = servers.pop()!;
    await server.close();
  }
});

describe("TcpRedisKeyValueStore against a real socket", () => {
  it("authenticates, selects the database, and runs SET/GET", async () => {
    const server = await startFakeRedis();
    servers.push(server);
    const store = new TcpRedisKeyValueStore(
      parseRedisUrl(`redis://appuser:s%40cret@127.0.0.1:${server.port}/3`),
    );

    expect(store.name).toBe("tcp-redis");
    await store.set("key", "a value with spaces", 90);
    expect(await store.get("key")).toBe("a value with spaces");
    expect(await store.get("missing")).toBeNull();

    const setCall = server.commands.find((command) => command[0] === "SET");
    expect(setCall).toEqual(["SET", "key", "a value with spaces", "EX", "90"]);
    expect(server.commands.filter((command) => command[0] === "AUTH").length).toBeGreaterThan(0);
    expect(server.commands.filter((command) => command[0] === "AUTH")[0]).toEqual([
      "AUTH",
      "appuser",
      "s@cret",
    ]);
    expect(server.commands.filter((command) => command[0] === "SELECT")[0]).toEqual(["SELECT", "3"]);
  });

  it("increments fixed windows, sets EXPIRE on first use, and reads TTL", async () => {
    const server = await startFakeRedis();
    servers.push(server);
    const store = new TcpRedisKeyValueStore(parseRedisUrl(`redis://127.0.0.1:${server.port}`));

    expect(await store.increment("counter", 75)).toEqual({ count: 1, ttlSeconds: 75 });
    expect(await store.increment("counter", 75)).toEqual({ count: 2, ttlSeconds: 75 });
    expect(server.commands.filter((command) => command[0] === "EXPIRE")).toHaveLength(1);
    expect(server.expiry.get("counter")).toBe("75");

    // A counter without a TTL gets one repaired.
    server.counts.set("notime", 4);
    server.expiry.delete("notime");
    expect(await store.increment("notime", 20)).toEqual({ count: 5, ttlSeconds: 20 });
    expect(server.expiry.get("notime")).toBe("20");
  });

  it("rejects with the server error message and exposes raw command encoding", async () => {
    const server = await startFakeRedis();
    servers.push(server);
    const store = new TcpRedisKeyValueStore(parseRedisUrl(`redis://127.0.0.1:${server.port}`));
    server.failNextGet = true;

    await expect(store.get("key")).rejects.toThrow(/simulated failure/);
    expect(encodeRespCommand([1, "two words"]).toString("utf8")).toBe(
      "*2\r\n$1\r\n1\r\n$9\r\ntwo words\r\n",
    );
    // The store recovers on the next call (one connection per command).
    expect(await store.get("key")).toBeNull();
  });
});
