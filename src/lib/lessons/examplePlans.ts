import type { ExampleId } from "@/lib/exampleTopics";
import type { PositionedScene } from "@/lib/scene/layout";
import type { LessonCheckpoint, LessonPlan } from "./plan";
import { buildLegacyLessonPlan } from "./plan";
import type { LessonTurn } from "./types";

export type ExampleChapterMeta = {
  takeaway: string;
  checkpoint: LessonCheckpoint;
};

/**
 * Hand-authored chapter takeaways and recall checkpoints for the three
 * examples. Headings, steps and craft come from the hand-built scenes and
 * answer sections so the plan always stays aligned with them.
 */
export const EXAMPLE_PLANS: Record<ExampleId, Record<string, ExampleChapterMeta>> = {
  redis: {
    connection: {
      takeaway:
        "Redis runs in its own process, so your app needs the URL, a real connection, and a credential check before it can cache anything.",
      checkpoint: {
        question: "Why isn't the Redis URL enough on its own to start caching?",
        answer:
          "The URL only says where Redis lives. The client still has to open a connection to that server and authenticate before it can send commands.",
      },
    },
    middleware: {
      takeaway:
        "Cache middleware runs before the route handler, so a hit can skip your database work entirely.",
      checkpoint: {
        question: "Why is cache middleware placed before the route handler?",
        answer:
          "Because a cache hit should return immediately. Running the handler first would waste the database read the cache is meant to avoid.",
      },
    },
    request: {
      takeaway:
        "The middleware turns the incoming request into a cache key, asks Redis, and gets a nil reply on a miss.",
      checkpoint: {
        question: "What does a nil reply from Redis mean when the middleware asks for a cache key?",
        answer:
          "A nil reply means the key is not cached (a miss), so the request has to continue to the database-backed handler.",
      },
    },
    "save-and-respond": {
      takeaway:
        "On a miss, the handler reads from the database, stores the result in Redis, and then sends the response.",
      checkpoint: {
        question: "What are the three steps a cache miss triggers before the response goes out?",
        answer:
          "Read the value from the database, save it in Redis under the cache key, and then return the response to the client.",
      },
    },
    "cache-hit": {
      takeaway:
        "A second request for the same key finds it in Redis and returns it without touching the database.",
      checkpoint: {
        question: "How does the second request differ from the first one?",
        answer:
          "The middleware finds the key in Redis, so Redis returns the cached value directly and the route handler and database are skipped.",
      },
    },
    "failure-fallback": {
      takeaway:
        "When Redis is unreachable, the middleware fails open and lets the request read from the database so users still get their data.",
      checkpoint: {
        question: "What should the app do when Redis is down?",
        answer:
          "Treat the cache as a miss (fail open) and let the route handler read from the database, rather than failing the whole request.",
      },
    },
  },
  websocket: {
    handshake: {
      takeaway:
        "A WebSocket begins as a normal HTTP request with an Upgrade header, and the server agrees with 101 Switching Protocols.",
      checkpoint: {
        question: "Which HTTP status code tells the client that the connection is switching to WebSocket?",
        answer:
          "101 Switching Protocols. After the upgrade request and that reply, both sides stop speaking plain HTTP on that connection.",
      },
    },
    "open-connection": {
      takeaway:
        "After the handshake, one TCP connection stays open so either side can send data at any time.",
      checkpoint: {
        question: "How does an open WebSocket connection differ from ordinary HTTP polling?",
        answer:
          "HTTP polling opens a new request each time and wastes headers, while an open WebSocket stays connected and lets either side send a message whenever it has one.",
      },
    },
    frames: {
      takeaway:
        "Messages travel as lightweight frames in both directions over the same open connection.",
      checkpoint: {
        question: "What is a WebSocket frame?",
        answer:
          "A small framed message with a little header and a payload that carries data in one direction over the open connection.",
      },
    },
    "keep-alive": {
      takeaway:
        "Ping and pong control frames check that the connection is still alive before a proxy or network silently drops it.",
      checkpoint: {
        question: "Why do WebSocket connections send ping and pong frames?",
        answer:
          "To verify the other side is still reachable and keep the connection from being closed as idle by a proxy or NAT.",
      },
    },
    disconnect: {
      takeaway:
        "Connections eventually drop, so clients should notice, clean up, and reconnect with a bounded backoff instead of hammering the server.",
      checkpoint: {
        question: "What should a WebSocket client do after an unexpected disconnect?",
        answer:
          "Detect the close, clean up the old connection, and reconnect with a delay that backs off so reconnects don't flood the server.",
      },
    },
  },
  "ai-model": {
    tokens: {
      takeaway:
        "The model never sees raw words: the prompt is split into tokens, each token maps to an ID, and those IDs become vectors.",
      checkpoint: {
        question: "Why does a language model split text into tokens instead of reading whole sentences?",
        answer:
          "Models work with numbers. Tokenization breaks text into a fixed vocabulary of pieces, and each piece has an ID that can be turned into a vector.",
      },
    },
    embeddings: {
      takeaway:
        "Token IDs become embedding vectors, and positional information is mixed in so the model knows word order.",
      checkpoint: {
        question: "What two things does an embedding vector for a token encode in the input?",
        answer:
          "The learned meaning of the token and its position in the sequence, so the model can tell both what a token is and where it appeared.",
      },
    },
    attention: {
      takeaway:
        "Attention lets each token look at the other tokens and pull in the context it needs to interpret itself.",
      checkpoint: {
        question: "What question does the attention step answer for each token?",
        answer:
          "Which other tokens in the sequence matter for this token right now? Attention weights decide how much information each token takes from the others.",
      },
    },
    "next-token": {
      takeaway:
        "The model turns its final hidden state into a probability score for every vocabulary token, then samples one as the next token.",
      checkpoint: {
        question: "How is the next token chosen after the model produces probabilities?",
        answer:
          "One token is sampled from the probability distribution over the vocabulary, so likely tokens are picked often but not always.",
      },
    },
    "generation-loop": {
      takeaway:
        "The chosen token is appended to the prompt and the whole forward pass runs again until a stop token or length limit ends the loop.",
      checkpoint: {
        question: "Why does generating one word require running the model again?",
        answer:
          "Each pass produces only the next token. That token is appended to the input, and the model runs again so later tokens can attend to it.",
      },
    },
    training: {
      takeaway:
        "Training is a separate loop that compares predictions with correct next tokens and nudges weights to lower the loss before you ever chat with the model.",
      checkpoint: {
        question: "What does training change in the model, and when does it happen?",
        answer:
          "Training adjusts the model's weights to reduce prediction error on many examples. It happens before you chat, while generation just uses the learned weights.",
      },
    },
  },
};

/**
 * Builds the display plan for a hand-built example: exact sections/steps from
 * its scene and answer sections, plus authored takeaways and checkpoints.
 */
export function buildExamplePlan(
  exampleId: ExampleId,
  positioned: PositionedScene,
  turns: LessonTurn[],
): LessonPlan {
  const legacy = buildLegacyLessonPlan({ scene: positioned.scene, turns });
  const initialTurn = turns.find((turn) => turn.question === null) ?? turns[0];
  const metaBySection = EXAMPLE_PLANS[exampleId];

  return {
    ...legacy,
    chapters: legacy.chapters.map((chapter) => {
      const section = initialTurn?.sections.find((item) => item.id === chapter.id);
      const meta = metaBySection[chapter.id];
      const heading = (section?.heading ?? chapter.heading).slice(0, 80);
      return {
        ...chapter,
        heading,
        takeaway: meta?.takeaway ?? chapter.takeaway,
        checkpoint:
          meta?.checkpoint ?? {
            question: `What should you remember from "${heading}"?`,
            answer: chapter.takeaway,
          },
      };
    }),
  };
}
