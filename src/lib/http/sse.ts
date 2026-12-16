export type SseMessage = {
  event: string;
  data: string;
};

/** Encodes one SSE frame. Data is JSON so it never contains raw newlines. */
export function encodeSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export type SseParser = {
  push: (chunk: string) => void;
  flush: () => void;
};

/**
 * Incremental SSE parser used by the browser. Handles events split across
 * chunks, CRLF endings, comments (`:`), and multi-line data fields.
 */
export function createSseParser(onMessage: (message: SseMessage) => void): SseParser {
  let buffer = "";

  function processBlock(block: string) {
    let event = "message";
    const dataLines: string[] = [];

    for (const line of block.split(/\r?\n/)) {
      if (!line || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "event") event = value || "message";
      else if (field === "data") dataLines.push(value);
    }

    if (dataLines.length === 0) return;
    onMessage({ event, data: dataLines.join("\n") });
  }

  return {
    push(chunk: string) {
      buffer += chunk;
      let match: RegExpExecArray | null;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const block = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        processBlock(block);
      }
    },
    flush() {
      if (buffer.trim()) processBlock(buffer);
      buffer = "";
    },
  };
}
