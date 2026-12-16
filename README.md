# Theater Mode — Visual Learning

Type any topic or paste study material. The app plays an animated, step-by-step diagram of what happens behind the scenes, with a clear explanation beside the stage and a complete written answer below.

- **Live site:** <https://ai-diagram-flow.vercel.app>
- **Repository:** <https://github.com/Athaher-Sayem/ai-diagram-flow>
- **Product brief:** `Master prompt theater-mode visual learning website.md`

## What it does

- **Three hand-built example lessons** (Redis caching, WebSocket connection, how an AI model answers) that play instantly without calling the AI.
- **AI lesson generation** — the model returns only a JSON scene script. The app validates it with Zod and a semantic validator (references, packet endpoints, limits), retries with a repair prompt on failure, lays it out with ELK or deterministic layouts, and plays it on our own React Flow stage. The model never writes HTML, SVG, or CSS.
- **Visual blocks** — code, KV tables, charts, heatmaps, token strips, probability bars, comparisons, and headers render only from validated scene fields.
- **Streaming written answer** — section-marked Markdown (sanitized with `rehype-sanitize`) streams under the stage. Headings and TOC jump the stage to the matching step, and the active step highlights its answer section.
- **Follow-up questions** — each follow-up can add new steps to the scene without changing existing ones, then streams a new answer turn. Follow-ups on examples create a saved derived lesson.
- **Theater mode + accessibility** — fullscreen theater dialog with focus trap, keyboard shortcuts, reduced-motion mode (static packets, instant camera cuts), a per-step screen-reader transcript, live step announcements, mobile layout, and automated axe checks.
- **Saved lessons, history, and share links** — lessons are stored in Postgres, listed in an anonymous per-visitor history, reopenable without calling the AI, and shareable as public read-only `/s/:shareId` pages.
- **Repeated topics skip the AI** — a normalized topic/material hash is checked in Redis (or the in-memory store) first and then in Postgres. A cache hit clones the scene and written answer for the current visitor and streams instantly with `cached: true`.
- **Rate limiting** — fixed-window limits per IP/visitor on lesson generation and follow-ups (429 with `Retry-After`).

## Stack

Next.js 16 (App Router, TypeScript) · React 19 · Tailwind CSS 4 · React Flow (`@xyflow/react`) · Motion · elkjs · Zustand · Zod · server-only OpenCode Go adapter (Chat Completions over SSE) · `postgres` (postgres.js) for PostgreSQL · `@upstash/redis` for the Upstash REST path and a small RESP client for `REDIS_URL` · Playwright + axe-core + Vitest.

## How a lesson is generated

1. `POST /api/lessons` validates the input, resolves the anonymous visitor cookie, and checks the rate limit.
2. It computes `sha256` of the normalized topic/material (`topic_hash`) and looks for cached content: Redis/memory cache first, then the newest Postgres lesson with that hash. On a hit it copies only the initial answer turn into a fresh lesson owned by the current visitor and streams `meta → scene-ready → answer-plan → answer-done → done` with **no provider call**.
3. On a miss, the provider generates a scene JSON script. The pipeline validates it, repairs up to two times, and computes layout. Progress stages stream to the browser; playback starts as soon as a valid scene is ready.
4. The written answer streams with `[[SECTION:<id>]]` markers and `[[FOLLOWUPS]]`; missing sections trigger one repair pass. Markdown is sanitized before rendering.
5. The finished lesson is saved to Postgres (`lessons` table, created automatically) and written to the topic cache (7-day TTL).

## API

| Route | Purpose |
| --- | --- |
| `POST /api/lessons` | Generate (or serve cached) lesson + written answer as SSE; sets visitor cookie |
| `POST /api/lessons/:id/follow-up` | Revise the scene (append-only) and stream a follow-up answer turn |
| `GET /api/lessons/:id` | Reopen a saved lesson (omits pasted material) |
| `POST /api/lessons/:id/share` | Create/return a public share id (`{ shareId, path }`) |
| `GET /api/history` | List the visitor's saved lessons, newest first |
| `GET /s/:shareId` | Public read-only shared lesson page (no follow-ups) |

Errors are JSON `{ error: { code, message } }`; SSE streams emit typed events (`meta`, `progress`, `scene-ready`, `diagram-error`, `answer-plan`, `answer-delta`, `answer-done`, `error`, `done`). See `src/lib/lessons/events.ts`.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / pause (ignored while typing or on a focused control) |
| `←` / `→` | Previous / next step |
| `F` | Enter / exit theater mode |
| `Esc` | Leave theater mode, close a block popover, or exit the block dialog |
| `Tab` | Focus stays trapped inside the theater dialog while it is open |

## Local development

```bash
npm install
cp .env.example .env.local   # fill in OPENCODE_API_KEY (server-only)
npm run dev                  # http://localhost:3000
```

Useful checks:

```bash
npm run test          # Vitest unit + integration tests
npm run test:coverage # coverage report
npm run lint
npm run typecheck
npm run build
npm run test:e2e      # Playwright (starts dev server on port 3100; see playwright.config.ts)
npm run evaluate:scenes  # live 12-topic scene-generation evaluation (uses the provider key server-side)
npm run verify:infra     # live Postgres + Redis verification (reads .env.local / REDIS_URL)
```

### Configuration

All secrets are server-only — nothing is prefixed with `NEXT_PUBLIC_`.

| Variable | Required | Notes |
| --- | --- | --- |
| `OPENCODE_API_KEY` | yes (or `OPENCODE_API`) | OpenCode Go key; never logged or sent to the browser |
| `OPENCODE_MODEL` | no | defaults to `deepseek-v4.1-flash` |
| `OPENCODE_BASE_URL` | no | defaults to `https://opencode.ai/inference/go` |
| `DATABASE_URL` | recommended | PostgreSQL URL. Without it lessons live in memory and reset on restart |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | optional | Upstash REST Redis (selected first) |
| `REDIS_URL` | optional | Standard Redis (`redis://` / `rediss://`), e.g. local `redis:7-alpine` |
| `RATE_LIMIT_*` | optional | `RATE_LIMIT_GENERATE_MAX` (15), `RATE_LIMIT_GENERATE_WINDOW_SECONDS` (600), `RATE_LIMIT_FOLLOWUP_MAX` (30), `RATE_LIMIT_FOLLOWUP_WINDOW_SECONDS` (600) |

Store selection:

- **Repository:** `PostgresLessonRepository` when `DATABASE_URL` is set; otherwise an in-memory repository (used by tests and local runs without a database). The `lessons` table and indexes (`owner_id + updated_at`, `topic_hash + updated_at`, unique `share_id`) are created idempotently on first use.
- **Cache / rate-limit store:** Upstash REST if configured, else `REDIS_URL` (minimal RESP2 client in `src/lib/cache/tcp-redis.ts`), else an in-memory store. Cache and rate-limiter operations fail open (log the error class only) if Redis is unavailable.
- **Topic cache:** `tflow:v1:topic:<sha256>` stores scene + initial answer turn (never other visitors' follow-up turns) with a 7-day TTL. **Rate windows:** `tflow:v1:rl:<scope>:<identity>`.

## Data and privacy

- Anonymous visitor id in the `tflow_visitor` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, 1-year expiry). No login, payments, or file upload in v1.
- History is scoped to that visitor id; share links are public and read-only. Anyone with a share URL can view the lesson.
- Pasted study material stays server-side for follow-ups and is omitted from `GET /api/lessons/:id` and history responses.
- Shared topic cache entries contain only the initial answer; follow-up questions and answers stay in that visitor's saved lesson.

## Deployment

The project is linked to Vercel (`athaher-sayem-1346s-projects/ai-diagram-flow`) with a Neon Postgres database (`ai-diagram-flow-db`, free plan) connected via the Vercel Marketplace (`DATABASE_URL` in Production, Preview, and Development). `OPENCODE_API_KEY` is set as an encrypted Vercel environment variable for all three environments.

```bash
npx vercel --prod --yes
```

Notes:

- API routes use `runtime = "nodejs"` and `maxDuration = 300` (a real lesson can take 1–6 minutes; the pipeline retries timeouts).
- On Vercel without a Redis integration, repeated topics are still served without an AI call through the Postgres `topic_hash` lookup. To add Redis, connect an Upstash/Redis Marketplace integration (or set `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` or `REDIS_URL`) in the project's environment variables; the app selects it automatically on the next deployment.
- Pushing to `main` also triggers a production deployment through the connected GitHub repository.

## Evaluations and verification

- **Online production check (2026-12-17 UTC, <https://ai-diagram-flow.vercel.app>):** a cold lesson ("How a for loop repeats work in a program") generated and saved in **163.8 s** (loop template, 9 steps, 7 nodes, 5 answer sections, `saved: true`); an identical repeat (case/whitespace variant) returned in **0.4 s** with `cached: true` and no AI call through the Neon `topic_hash` lookup; `GET /api/lessons/:id`, `GET /api/history`, `POST /api/lessons/:id/share`, and the public `/s/:shareId` page (read-only, no follow-up form) all returned 200. A second warm topic ("How HTTP caching works with ETags") also returned `cached: true` on production.
- **Local production server with Neon Postgres + real Redis (`redis:7-alpine`):** repeated topic hit the Redis key `tflow:v1:topic:<sha256>` in **539 ms** with `cached: true` and no AI call; a cold ETags attempt hit an upstream timeout (364.5 s) and the next attempt succeeded in 96.5 s and populated Redis.
- **Scene generation (live):** `docs/evaluations/phase-3-live-evaluation.md` — 12 topics across the five templates on `deepseek-v4.1-flash`: 9/12 produced valid scenes passing all readability heuristics (all five templates observed); 3/12 failed with upstream provider timeouts after 3 × 120 s attempts (the for-loop topic timed out during that batch and generated successfully live later).
- **Infrastructure:** `npm run verify:infra` passed against Neon Postgres (schema, insert/get/update, topic hash lookup, owner history, share ids, non-UUID guard, cleanup) and a local Redis container (SET/GET, INCR/EXPIRE/TTL, rate limiter, lesson cache round-trip, `KEYS tflow:v1:topic:*`).
- **Browser tests (Playwright, 21 tests):** playback/theater/keyboard-only navigation, theater focus trap, mobile layout, reduced motion, axe accessibility audit, generation streaming/errors, written answer/step sync/follow-ups, history/reopen/share, and the example scenes.
- **Unit/integration tests (Vitest, 34 files / 256 tests):** scene validation, player engine/timeline/camera/store, layout/geometry, prompt parsing, provider adapter, answer parsing/planning, streaming client, turn reducer, cache stores (memory, Upstash REST, RESP TCP), Postgres/Redis adapters, visitor cookies, rate limiting, TheaterApp state flows with stubbed children, and the API routes. Coverage: **82.45% statements, 84.72% lines, 82.17% functions** (66.89% branches; React Flow stage/presentational components are exercised mainly through Playwright).

## Project layout

```
src/app/                  App Router pages (/, /s/[shareId]) and API routes
src/components/           Theater UI, answer panel, history, shared lesson, forms
src/components/theater/   Player store/provider, stage, inspector, transport, session
src/lib/ai/               OpenCode Go adapter, prompts, scene & answer generators
src/lib/scene/            Zod schema, validator, ELK/custom layout, storyboards
src/lib/player/           Deterministic engine, timeline, camera helpers
src/lib/cache/            KV stores (memory, Upstash REST, RESP TCP Redis), lesson cache
src/lib/db/               Postgres client/schema and PostgresLessonRepository
src/lib/lessons/          Repository contract, examples, visitor cookie, topic hash, input
src/lib/http/             SSE helpers and rate limiting
docs/storyboards/         WebSocket and AI-model storyboards
docs/evaluations/         Live scene evaluation report
scripts/                  Live evaluation and Phase 6 infrastructure verification scripts
tests/                    unit/, integration/, e2e/, fixtures/
```

## Known limitations

- Upstream model latency is variable (60–360 s per lesson in live runs). The interface stays responsive by streaming progress and falls back to a written-only view if only the diagram fails. API routes declare `maxDuration = 300`; a lesson that exceeds that on Vercel is cut off by the platform (retry later or configure a longer-running host).
- Redis Marketplace provisioning on Vercel required an interactive browser terms acceptance, so the deployed site currently uses the Postgres `topic_hash` fallback for repeat topics (0.4 s verified). The Redis adapters are implemented and verified against a real Redis server locally and activate as soon as `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` or `REDIS_URL` are present in the deployment environment.
- Shared links are public read-only; there is no revoke UI yet.
- No login, payments, or file upload in v1.
