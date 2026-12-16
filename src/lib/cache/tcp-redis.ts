import net from "node:net";
import tls from "node:tls";
import type { KeyValueStore, RateWindow } from "./kv";

export type RespValue = string | number | null | RespValue[];

const CRLF = Buffer.from("\r\n");

/** Encodes one command as a RESP2 array of bulk strings. */
export function encodeRespCommand(args: Array<string | number>): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)];
  for (const arg of args) {
    const data = Buffer.from(String(arg), "utf8");
    parts.push(Buffer.from(`$${data.length}\r\n`), data, CRLF);
  }
  return Buffer.concat(parts);
}

function findCrlf(buffer: Buffer, start: number): number {
  for (let index = start; index < buffer.length - 1; index += 1) {
    if (buffer[index] === 13 && buffer[index + 1] === 10) return index;
  }
  return -1;
}

/**
 * Parses one RESP2 reply starting at `offset`. Returns null when more bytes are
 * needed. Error replies throw so callers can fail open.
 */
export function parseRespReply(
  buffer: Buffer,
  offset = 0,
): { value: RespValue; nextOffset: number } | null {
  if (offset >= buffer.length) return null;
  const prefix = String.fromCharCode(buffer[offset]);
  const lineEnd = findCrlf(buffer, offset + 1);
  if (lineEnd === -1) return null;
  const line = buffer.toString("utf8", offset + 1, lineEnd);
  const afterLine = lineEnd + 2;

  if (prefix === "+") return { value: line, nextOffset: afterLine };
  if (prefix === "-") throw new Error(`Redis error: ${line.slice(0, 80)}`);
  if (prefix === ":") return { value: Number.parseInt(line, 10), nextOffset: afterLine };

  if (prefix === "$") {
    const length = Number.parseInt(line, 10);
    if (Number.isNaN(length)) throw new Error("Invalid RESP bulk length.");
    if (length === -1) return { value: null, nextOffset: afterLine };
    const end = afterLine + length;
    if (buffer.length < end + 2) return null;
    return { value: buffer.toString("utf8", afterLine, end), nextOffset: end + 2 };
  }

  if (prefix === "*") {
    const count = Number.parseInt(line, 10);
    if (Number.isNaN(count)) throw new Error("Invalid RESP array length.");
    if (count === -1) return { value: null, nextOffset: afterLine };
    const items: RespValue[] = [];
    let cursor = afterLine;
    for (let index = 0; index < count; index += 1) {
      const parsed = parseRespReply(buffer, cursor);
      if (!parsed) return null;
      items.push(parsed.value);
      cursor = parsed.nextOffset;
    }
    return { value: items, nextOffset: cursor };
  }

  throw new Error(`Unknown RESP prefix "${prefix}".`);
}

export type RedisConnectionOptions = {
  host: string;
  port: number;
  username?: string;
  password?: string;
  database?: number;
  tls: boolean;
};

export function parseRedisUrl(url: string): RedisConnectionOptions {
  const parsed = new URL(url);
  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    throw new Error("REDIS_URL must start with redis:// or rediss://.");
  }
  const database = parsed.pathname.replace(/^\//, "");
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    database: database ? Number(database) : undefined,
    tls: parsed.protocol === "rediss:",
  };
}

const COMMAND_TIMEOUT_MS = 4000;

/**
 * Minimal RESP2 client for a standard Redis server (REDIS_URL), used for local
 * development, self-hosting, and integration verification. Opens one short-lived
 * connection per call; volume here is a handful of commands per request.
 */
export class TcpRedisKeyValueStore implements KeyValueStore {
  readonly name = "tcp-redis";
  private readonly options: RedisConnectionOptions;

  constructor(options: RedisConnectionOptions) {
    this.options = options;
  }

  private async command(args: Array<string | number>): Promise<RespValue> {
    const { options } = this;
    return new Promise<RespValue>((resolve, reject) => {
      const socket = options.tls
        ? tls.connect({ host: options.host, port: options.port, servername: options.host })
        : net.connect({ host: options.host, port: options.port });
      let settled = false;
      let buffer: Buffer = Buffer.alloc(0);
      let expectedReplies = 0;
      const replies: RespValue[] = [];
      let timer: ReturnType<typeof setTimeout> | null = null;

      const finish = (error: Error | null) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        socket.setTimeout(0);
        socket.removeAllListeners();
        socket.on("error", () => undefined);
        socket.destroy();
        if (error) reject(error);
        else resolve(replies[replies.length - 1] ?? null);
      };

      timer = setTimeout(
        () => finish(new Error("Redis command timed out.")),
        COMMAND_TIMEOUT_MS,
      );

      const send = () => {
        const commands: Array<Array<string | number>> = [];
        if (options.password) {
          commands.push(
            options.username ? ["AUTH", options.username, options.password] : ["AUTH", options.password],
          );
        }
        if (options.database && options.database !== 0) {
          commands.push(["SELECT", options.database]);
        }
        commands.push(args);
        expectedReplies = commands.length;
        socket.write(Buffer.concat(commands.map(encodeRespCommand)));
      };

      socket.once(options.tls ? "secureConnect" : "connect", send);
      socket.on("data", (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        try {
          while (replies.length < expectedReplies) {
            const parsed = parseRespReply(buffer, 0);
            if (!parsed) break;
            replies.push(parsed.value);
            buffer = buffer.subarray(parsed.nextOffset);
          }
          if (replies.length >= expectedReplies && expectedReplies > 0) {
            finish(null);
          }
        } catch (error) {
          finish(error instanceof Error ? error : new Error("Redis parse error."));
        }
      });
      socket.once("error", (error) => {
        finish(error);
      });
      socket.once("timeout", () => {
        finish(new Error("Redis connection timed out."));
      });
      socket.setTimeout(COMMAND_TIMEOUT_MS);
    });
  }

  async get(key: string): Promise<string | null> {
    const value = await this.command(["GET", key]);
    return typeof value === "string" ? value : null;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.command(["SET", key, value, "EX", Math.max(1, Math.trunc(ttlSeconds))]);
  }

  async increment(key: string, ttlSeconds: number): Promise<RateWindow> {
    const windowSeconds = Math.max(1, Math.trunc(ttlSeconds));
    const count = Number(await this.command(["INCR", key]));
    if (count === 1) await this.command(["EXPIRE", key, windowSeconds]);
    let ttl = Number(await this.command(["TTL", key]));
    if (ttl < 0) {
      await this.command(["EXPIRE", key, windowSeconds]);
      ttl = windowSeconds;
    }
    return { count, ttlSeconds: Math.max(1, ttl) };
  }
}
