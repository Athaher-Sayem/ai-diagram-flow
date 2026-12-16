"use client";

import { ArrowUp, BookOpen, CircleAlert, CornerDownRight, FileCode2 } from "lucide-react";
import { useState, type FormEvent } from "react";

type PreviewAnswerProps = {
  state: "playing" | "finished" | "error";
  onRetryDiagram: () => void;
};

const FOLLOW_UP_SUGGESTIONS = [
  "What happens if two requests miss the cache at the same time?",
  "Why store the result in Redis instead of memory?",
  "How would a cache hit look different?",
];

export function PreviewAnswer({ state, onRetryDiagram }: PreviewAnswerProps) {
  const [followUp, setFollowUp] = useState("");
  const finished = state === "finished";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  return (
    <section id="written-answer" className="answer-section" aria-labelledby="answer-title">
      <div className="panel answer-panel">
        <div className="answer-head">
          <div className="answer-head-title">
            <span className="answer-icon" aria-hidden="true">
              <BookOpen size={17} />
            </span>
            <div>
              <p className="eyebrow">Written answer</p>
              <h2
                id="answer-title"
                style={{ marginTop: 3, fontSize: 18, letterSpacing: "-0.02em" }}
              >
                How Redis caching works behind the scenes
              </h2>
            </div>
          </div>
          <span className="template-chip">Architecture · 12-step scene</span>
        </div>

        {state === "error" ? (
          <div className="answer-banner is-error" role="status">
            <CircleAlert size={17} aria-hidden="true" />
            <span>
              The animated diagram could not be built, but your complete written answer is ready
              below.
            </span>
            <button type="button" className="btn btn-ghost" onClick={onRetryDiagram}>
              Retry diagram
            </button>
          </div>
        ) : null}

        <div className="answer-body">
          <aside className="answer-aside" aria-label="In this answer">
            <div className="answer-aside-sticky">
              <p className="eyebrow">In this answer</p>
              <nav aria-label="Answer sections">
                <ul className="answer-toc">
                  <li>
                    <a href="#answer-why-url">Why the app needs a URL</a>
                  </li>
                  <li>
                    <a href="#answer-connection">One connection, then a check</a>
                  </li>
                  <li>
                    <a href="#answer-request-path">Middleware before the handler</a>
                  </li>
                  <li>
                    <a href="#answer-cache">A miss, a save, then a hit</a>
                  </li>
                  <li>
                    <a href="#answer-fallback">When Redis is down</a>
                  </li>
                </ul>
              </nav>
            </div>
          </aside>

          <article className="answer-main">
            <p className="answer-lead">
              Caching with Redis means putting a small, fast store in front of your database. The
              app still owns the data; Redis just keeps a recent copy so common requests can skip
              the slower trip to the database.
            </p>

            <h3 id="answer-why-url" className="answer-h2">
              Why the app needs a connection URL
            </h3>
            <p className="answer-p">
              Your code never guesses where Redis lives. At startup, the app reads a value such as{" "}
              <code>REDIS_URL</code> from its environment and hands it to the Redis client library.
              That single string carries the host, port, and password (or username and password).
              Keeping it in the environment means the same code can talk to a local Redis during
              development and a managed Redis server in production.
            </p>

            <h3 id="answer-connection" className="answer-h2">
              One connection, then a check
            </h3>
            <p className="answer-p">
              The client library uses that URL to open a connection. Redis may ask for a password
              with an <code>AUTH</code> command; when the password is correct, it replies{" "}
              <code>OK</code>. That connection is then reused by many requests, so the app does not
              pay the connection cost on every cache lookup.
            </p>

            <h3 id="answer-request-path" className="answer-h2">
              Middleware before the handler
            </h3>
            <p className="answer-p">
              Caching only helps if the cache check runs before the expensive work. That is why the
              cache middleware is registered before the route handler: every matching request is
              checked first, and the handler only runs if the cache cannot answer.
            </p>

            <div className="code-card" style={{ marginTop: 16 }}>
              <div className="code-card-head">
                <span className="code-card-file">
                  <FileCode2 size={13} aria-hidden="true" />
                  cache.js
                </span>
                <span>JavaScript</span>
              </div>
              <pre className="code-lines" tabIndex={0} aria-label="Cache lookup middleware">
                <code>
                  <span className="code-line">
                    <span className="code-line-no">1</span>
                    <span>{"const key = `cache:${req.originalUrl}`;"}</span>
                  </span>
                  <span className="code-line is-highlighted">
                    <span className="code-line-no">2</span>
                    <span>{"const cached = await redis.get(key);"}</span>
                  </span>
                  <span className="code-line is-highlighted">
                    <span className="code-line-no">3</span>
                    <span>{"if (cached) return res.json(JSON.parse(cached));"}</span>
                  </span>
                  <span className="code-line">
                    <span className="code-line-no">4</span>
                    <span>{"next();"}</span>
                  </span>
                </code>
              </pre>
            </div>

            <h3 id="answer-cache" className="answer-h2">
              A miss, a save, then a hit
            </h3>
            <p className="answer-p">
              The first request for <code>/products/42</code> builds a key from the route, asks Redis
              for it, and gets <code>nil</code> because nothing is stored yet. The request then
              continues to the route handler, which reads the row from the database. Before sending
              the response, the app saves the JSON in Redis with an expiry time, such as{" "}
              <code>SET cache:/products/42 &quot;…&quot; EX 60</code>. Expiry matters: it keeps
              stale data from living forever without manual cleanup.
            </p>
            <p className="answer-p">
              When the same request arrives again while the entry exists, the middleware gets the
              stored value from Redis and returns it immediately. The route handler and database are
              never called, so the response is faster and the database does less work.
            </p>

            <h3 id="answer-fallback" className="answer-h2">
              When Redis is down
            </h3>
            <p className="answer-p">
              A cache is an optimization, not the source of truth. If the connection to Redis fails,
              a careful app catches the error, logs it, and continues to the route handler so the
              database can still answer. The user gets their data even though the cache is
              unavailable. Without that error handling, a Redis outage would turn a speed problem
              into a full outage.
            </p>

            <div className="takeaway-card">
              <p className="eyebrow">Remember this</p>
              <p>
                The cache check goes before the handler, the key must match the request exactly,
                every entry has an expiry, and a cache failure should never take the whole app down.
              </p>
            </div>

            <form className="answer-followup" onSubmit={handleSubmit}>
              <label className="sr-only" htmlFor="preview-followup">
                Ask a follow-up question
              </label>
              <CornerDownRight size={16} aria-hidden="true" style={{ color: "var(--muted)" }} />
              <input
                id="preview-followup"
                value={followUp}
                onChange={(event) => setFollowUp(event.target.value)}
                placeholder="Ask a follow-up question…"
                autoComplete="off"
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!followUp.trim()}
                aria-label="Send follow-up question"
                style={{ minHeight: 38, paddingInline: 12 }}
              >
                <ArrowUp size={16} aria-hidden="true" />
              </button>
            </form>

            {finished ? (
              <>
                <p className="eyebrow" style={{ marginTop: 18 }}>
                  Related questions
                </p>
                <div className="chip-row">
                  {FOLLOW_UP_SUGGESTIONS.map((question) => (
                    <button key={question} type="button" className="chip">
                      {question}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </article>
        </div>
      </div>
    </section>
  );
}
