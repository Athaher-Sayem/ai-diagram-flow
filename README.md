# Theater Mode — Visual Learning

Type any topic or paste study material. Theater Mode plans a chapter outline first, draws an animated blueprint stage of what happens behind the scenes, writes a daylight editorial lesson around it, and lets you read along while the diagram moves with your place on the page.

- **Live site:** <https://ai-diagram-flow.vercel.app>
- **Repository:** <https://github.com/Athaher-Sayem/ai-diagram-flow>
- **Product brief:** [`docs/product-brief.md`](docs/product-brief.md)

## What it does

- **Daylight editorial reading experience** — warm paper surfaces, serif display and reading type, cobalt accents, ink rules, and modular CSS (`src/app/styles/`). There is no dark theme; Theater mode stays in the same daylight palette too.
- **Three hand-built example lessons** (Redis caching, WebSocket connection, how an AI model answers) with authored plans, checkpoints and figures — they open instantly without calling the AI, both from the landing page covers and at `/examples/:exampleId`.
- **Outline-first AI lesson generation** — the provider first returns a validated lesson plan (template, estimated minutes, 3–6 chapters, takeaways, self-check questions, step skeleton, at least one failure step and at least half craft steps). Only then do the scene script and written answer generate in parallel from that plan. The scene must pass Zod + semantic validation plus deterministic plan conformance; a deterministic craft check triggers at most one self-review polish pass. Layout uses ELK or deterministic layouts and plays on our own React Flow stage — the model never writes HTML, SVG, or CSS.
- **Template picker** — choose `auto` or an explicit template (Architecture, Sequence, Pipeline, Loop, Tree). The choice changes the planner prompt and is part of the topic cache hash, so explicit-template lessons are cached separately from the default `auto` lesson.
- **Read-along lesson pages** — cinematic masthead, chapter rail, pinned stage synced to your scroll position (scrubbing the stage while paused), inline visual and code figures, self-check recall cards that reveal/hide answers, a follow-up thread with composer, and a fullscreen daylight theater overlay with focus trap and focus restore.
- **Movable blueprint stage** — drag to pan, `Ctrl`/`⌘` + wheel or pinch to zoom, plus Zoom in / Zoom out / Recenter controls. Stepping while in free view keeps your viewport; Play re-engages the follow camera and `R` recenters. Touch devices use an explicit **Explore diagram** toggle so plain swipes keep scrolling the page; plain wheel always scrolls the page on desktop.
- **Follow-up planner** — a follow-up question first goes through a planner that checks whether the existing scene is enough. Most questions take the fast path: answer with the current scene and write the answer without calling scene generation. When new steps are needed, one new chapter (1–3 steps) is appended to the plan and the scene is revised without changing existing steps. Follow-ups on examples derive a saved lesson.
- **Written answers and figures** — section-marked Markdown (sanitized with `rehype-sanitize`) follows the chapter outline; visual blocks (KV tables, charts, heatmaps, token strips, probability bars, comparisons, headers) and code snippets render as editorial figures. Step figures/visuals come from validated scene fields only.
- **Saved lessons, library and share links** — lessons are stored in PostgreSQL, listed in an anonymous per-visitor `/library` with reopen, copy/create share link, revoke link and delete (inline confirmation) actions, and shareable as public read-only `/s/:shareId` pages. Old saved lessons and share links created before plans existed still load via the legacy plan adapter.
- **Repeated topics skip the AI** — a normalized topic/material/template hash is checked in Redis (or the in-memory store) first and then in PostgreSQL. A cache hit is saved for the current visitor and streams the plan, scene and answer instantly with `cached: true`.
- **Rate limiting** — fixed-window limits per IP/visitor on lesson generation and follow-ups (429 with `Retry-After`).
- **Daily AI limit** — at most `AI_DAILY_LIMIT` new lessons and follow-ups per UTC day for all visitors together, counted in PostgreSQL. This caps AI requests even without Redis, where the per-visitor limits are kept separately by each server. If the count cannot be read, new AI work stops.

## How it fits together

```mermaid
flowchart TD
    T[Topic or study material] --> L[Rate limit]
    L --> H{Made before?}
    H -->|yes| R[Lesson page]
    H -->|no| B{Daily AI limit left?}
    B -->|no| X[Try again tomorrow]
    B -->|yes| P[AI plans the chapters]
    P --> S[Diagram scene, checked]
    P --> W[Written lesson]
    S --> R
    W --> R
    R --> D[(PostgreSQL)]
    R --> F[Follow-up questions]
    D --> H
```

## Stack

Next.js 16 (App Router, TypeScript) · React 19 · Tailwind CSS 4 + modular editorial CSS · React Flow (`@xyflow/react`) · Motion · elkjs · Zustand · Zod · server-only OpenAI-compatible Chat Completions adapter (SSE streaming; provider/model/key/base URL from `AI_*` env) · `postgres` (postgres.js) for PostgreSQL · `@upstash/redis` for the Upstash REST path and a small RESP client for `REDIS_URL` · Playwright + axe-core + Vitest.

## Pages and routes

| Route | Purpose |
| --- | --- |
| `/` | Daylight editorial landing page: prompt + template picker, featured blueprint plate, three example covers |
| `/new` | Lesson creation page; with `?topic=…&template=…` auto-starts the outline-first stream and replaces the URL to `/lessons/:id` after saving (server props stay fixed so streaming state survives) |
| `/lessons/:id` | Saved lesson read-along page with follow-ups and sharing |
| `/examples/:exampleId` | Hand-built example lesson (`redis`, `websocket`, `ai-model`) |
| `/library` | Visitor's saved lessons with open, share/copy, revoke and delete actions |
| `/s/:shareId` | Public read-only shared lesson (no follow-ups or share controls) |

## How a lesson is generated

1. `POST /api/lessons` validates the input (`input` plus optional `template`), resolves the anonymous visitor cookie, and checks the rate limit.
2. It computes `sha256` of the normalized topic/material/template (`topic_hash`) and looks for cached content: Redis/memory cache first, then the newest PostgreSQL lesson with that hash. On a hit it copies only the initial plan + answer turn into a fresh lesson owned by the current visitor and streams `meta → plan-ready → scene-ready → answer-plan → answer-done → done` with **no provider call**.
3. On a miss, `generateLessonPlan` asks the provider for a plan JSON (chapters, takeaways, checkpoints, planned steps with craft flags, template) and repairs validation errors up to two times. `plan-ready` and `answer-plan` stream first, so the chapter skeleton and prose appear immediately.
4. In parallel from that plan: `generateValidatedScene` builds the scene (schema + semantic validation, plan conformance, one craft-review polish pass, layout) and `generateAnswer` streams the chapter prose with `[[SECTION:<id>]]` markers and `[[FOLLOWUPS]]`. Scene success emits `scene-ready`; scene failure emits `diagram-error` while the written answer continues; answer failure emits an `error` event with scope `answer`.
5. The finished lesson — including the `plan` JSON — is saved to PostgreSQL (`lessons.plan jsonb` column, created idempotently) and written to the topic cache (7-day TTL). The `done` event reports `saved` and `cached`.
6. Follow-ups (`POST /api/lessons/:id/follow-up`): `planFollowUp` decides whether new steps are needed. Fast path answers with the current scene and saves a new turn. Needs-change path appends one chapter to the plan (emitting `plan-ready`), revises the scene append-only, emits `scene-ready`, then streams the follow-up answer. Example follow-ups insert a derived saved lesson.

## API

| Route | Purpose |
| --- | --- |
| `POST /api/lessons` | Generate (or serve cached) plan + scene + written answer as SSE; body `{ input, template? }`; sets visitor cookie |
| `POST /api/lessons/:id/follow-up` | Plan the follow-up, optionally append a chapter and revise the scene, stream a follow-up answer turn |
| `GET /api/lessons/:id` | Reopen a saved lesson (omits pasted material) and returns its plan (legacy plans adapted on read) |
| `DELETE /api/lessons/:id` | Delete a lesson owned by the visitor (clears share link) |
| `POST /api/lessons/:id/share` | Create/return a public share id (`{ shareId, path }`) for an owned lesson |
| `DELETE /api/lessons/:id/share` | Revoke the share link for an owned lesson; the old `/s/:shareId` returns 404 |
| `GET /api/history` | List the visitor's saved lessons, newest first, with chapter counts |
| `GET /s/:shareId` | Public read-only shared lesson page (no follow-ups) |

Errors are JSON `{ error: { code, message } }`; SSE streams emit typed events (`meta`, `progress`, `plan-ready`, `scene-ready`, `diagram-error`, `answer-plan`, `answer-delta`, `answer-done`, `error`, `done`). See `src/lib/lessons/events.ts`.

## Keyboard shortcuts and stage controls

| Input | Action |
| --- | --- |
| `Space` | Play / pause (ignored while typing or on a focused control) |
| `←` / `→` | Previous / next step |
| `R` | Recenter the diagram and re-engage camera following |
| `[` / `]` | Previous / next chapter |
| `F` | Enter / exit theater mode |
| `Esc` | Leave theater mode, close a block popover, or close the block dialog |
| `Tab` | Focus stays trapped inside the theater dialog while it is open |
| Mouse drag on stage | Pan into free view; steps keep your viewport while paused |
| `Ctrl`/`⌘` + wheel (or pinch), +/− buttons | Zoom the diagram; plain wheel keeps scrolling the page |
| `Explore diagram` (touch) | Explicitly enable touch pan/pinch on the stage; `Done exploring` restores page scrolling |

## Local development

```bash
npm install
cp .env.example .env.local   # fill in AI_API_KEY, AI_MODEL and AI_BASE_URL (server-only)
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
npm run evaluate:scenes  # live outline-first evaluation (uses the provider key server-side; EVAL_LIMIT optional)
npm run verify:infra     # live Postgres + Redis verification (reads .env.local / REDIS_URL)
```

### Configuration

All secrets are server-only — nothing is prefixed with `NEXT_PUBLIC_`.

| Variable | Required | Notes |
| --- | --- | --- |
| `AI_API_KEY` | yes | API key for the configured OpenAI-compatible provider; never logged or sent to the browser |
| `AI_MODEL` | yes | Provider model id (e.g. `vendor/model-name`) |
| `AI_BASE_URL` | yes | Base URL for an OpenAI-compatible Chat Completions API (e.g. `https://openrouter.ai/api/v1`, `https://api.groq.com/openai/v1`) or a full `.../chat/completions` URL |
| `AI_PROVIDER` | no | Display label for the provider (defaults to `openai-compatible`) |
| `AI_USER_AGENT` | no | Optional `User-Agent` sent to the provider |
| `DATABASE_URL` | recommended | PostgreSQL URL. Without it lessons live in memory and reset on restart |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | optional | Upstash REST Redis (selected first) |
| `REDIS_URL` | optional | Standard Redis (`redis://` / `rediss://`), e.g. local `redis:7-alpine` |
| `AI_DAILY_LIMIT` | optional | New lessons and follow-ups per day, all visitors together (100). One lesson makes several AI calls |
| `RATE_LIMIT_*` | optional | `RATE_LIMIT_GENERATE_MAX` (15), `RATE_LIMIT_GENERATE_WINDOW_SECONDS` (600), `RATE_LIMIT_FOLLOWUP_MAX` (30), `RATE_LIMIT_FOLLOWUP_WINDOW_SECONDS` (600) |

Store selection:

- **Repository:** `PostgresLessonRepository` when `DATABASE_URL` is set; otherwise an in-memory repository (used by tests and local runs without a database). The `lessons` table and indexes (`owner_id + updated_at`, `topic_hash + updated_at`, unique `share_id`) are created idempotently on first use; `ALTER TABLE ... ADD COLUMN IF NOT EXISTS plan jsonb` upgrades existing tables and old rows without a plan read back through the legacy adapter.
- **Cache / rate-limit store:** Upstash REST if configured, else `REDIS_URL` (minimal RESP2 client in `src/lib/cache/tcp-redis.ts`), else an in-memory store. Cache and rate-limiter operations fail open (log the error class only) if Redis is unavailable.
- **Topic cache:** `tflow:v1:topic:<sha256>` stores plan + scene + initial answer turn (never other visitors' follow-up turns) with a 7-day TTL. Default `auto` keeps the original hash; explicit templates include the template in the hash. **Rate windows:** `tflow:v1:rl:<scope>:<identity>`.

## Data and privacy

- Anonymous visitor id in the `tflow_visitor` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, 1-year expiry). No login, payments, or file upload.
- History, delete, share and revoke are scoped to that visitor id; share links are public and read-only. Anyone with a share URL can view the lesson until the owner revokes it.
- Pasted study material stays server-side for follow-ups and is omitted from `GET /api/lessons/:id` and history responses.
- Shared topic cache entries contain only the initial plan + answer; follow-up questions and answers stay in that visitor's saved lesson.

## Test coverage and accessibility

- **Unit and integration tests (Vitest):** 46 files / 329 tests. Coverage: **82.39% statements, 84.46% lines, 82.91% functions, 72.41% branches** (React Flow stage geometry and motion are exercised mainly through Playwright).
- **Browser tests (Playwright, 20 tests):** landing page + template picker, example read-along (rail/scroll sync, checkpoints, figures, theater focus trap/restore), plan-first creation and error retry, follow-up chapter append and example derivation, stage viewport (drag pan, free view persistence, zoom buttons, Ctrl+wheel vs plain wheel, Recenter button/`R`, mobile Explore toggle), library (copy/create/revoke/delete, error retry), keyboard-only flow, reduced motion, mobile stacking/overflow, and axe-core WCAG 2.2 AA audits of landing, lesson, theater overlay and library with zero serious/critical violations.
- **Accessible design details:** semantic landmarks and skip link, `aria-label` on icon controls, `aria-expanded`/`aria-controls` recall cards, visible focus rings, reduced-motion static packets and instant camera cuts, per-step screen-reader transcript and live step announcements, focus trap + focus restoration for Theater mode, and label-in-name accessible names on library actions.

## Deployment

The project is linked to Vercel (`athaher-sayem-1346s-projects/ai-diagram-flow`) with a Neon Postgres database (`ai-diagram-flow-db`, free plan) connected via the Vercel Marketplace (`DATABASE_URL` in Production, Preview, and Development). AI generation reads server-side `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`, and optional `AI_PROVIDER`; OpenCode Go is no longer configured for production. Without those variables, static pages, examples, saved lessons, and shares still work while new AI lessons return the configuration error until a provider is added in the Vercel project settings.

```bash
npx vercel --prod --yes
```

Notes:

- API routes use `runtime = "nodejs"` and `maxDuration = 300` (a real lesson can take 1–6 minutes; the pipeline retries timeouts).
- On Vercel without a Redis integration, repeated topics are still served without an AI call through the PostgreSQL `topic_hash` lookup. To add Redis, connect an Upstash/Redis Marketplace integration (or set `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` or `REDIS_URL`) in the project's environment variables; the app selects it automatically on the next deployment.
- Pushing to `main` also triggers a production deployment through the connected GitHub repository.

## Evaluations and verification

- **Outline-first live evaluation (2026-12-17 UTC, targeted 2-topic run with `EVAL_LIMIT=2`):** `docs/evaluations/plan-first-live-evaluation.md` — 2/2 topics produced a valid plan plus a conforming scene passing every heuristic (architecture and sequence templates; both 4 chapters / 8 steps / 4 checkpoints, 0 conformance issues, 0 craft concerns) in 134.5 s (1 plan / 1 scene attempt) and 208.8 s (2 / 2 attempts). Provider latency remains variable; the evaluator supports `EVAL_LIMIT` and records failures honestly.
- **Local production live check (`next start` + Neon Postgres + real OpenCode Go):** cold outline-first lesson with explicit template `architecture` generated in 350.6 s (plan-ready at 72.5 s with 4 chapters / 9 steps / 4 checkpoints; answer streamed 4 sections + 3 follow-ups; scene passed validation on attempt 3; saved); cached repeat returned in 489 ms with `cached: true` and no provider call; follow-up fast path ("Why can a bloom filter return a false positive?") returned in 28.6 s with no `plan-ready`/`scene-ready` (no scene revision); share create → `/s/:shareId` 200 → revoke 204 → old link 404; legacy share links `iEz1lpd3FAG3` and `wj0DAaZm6hXf` rendered 200 with chapter articles.
- **Production verification (2026-12-17 UTC, <https://ai-diagram-flow.vercel.app>):** deployed `08b9046`; `/`, `/new`, all three `/examples/*`, `/library`, legacy share links `iEz1lpd3FAG3` and `wj0DAaZm6hXf`, and unknown-share 404 checked. Cold generation with explicit template `sequence` ("How OAuth 2.0 authorization code flow works") completed in **119.7 s**: plan repaired on attempt 2, `plan-ready` at 27.9 s (4 chapters / 9 steps / 4 checkpoints), scene passed validation on attempt 1 at 119.6 s (9 steps / 5 nodes, `positioned: true`), 4 answer sections streamed, 3 follow-ups, `saved: true`. A repeat with the same template hit the Postgres topic-hash cache in **536 ms** (`cached: true`) and streamed `plan-ready → scene-ready → answer-done` with no provider call; the same cached path was also verified for the local bloom-filter topic in **682 ms**. Saved lesson API returned `plan` with 4 chapters, `/lessons/:id` returned 200, `/api/history` listed `chapterCount: 4`; share create returned 200, `/s/:shareId` 200, revoke 204, old share link 404. A production follow-up that genuinely needed new steps took the scene-change path in 105.1 s: the planner chose a new chapter, scene revision passed on attempt 2, `plan-ready` appended chapter 5 (12 steps / 5 checkpoints), `scene-ready` returned 12 steps / 7 nodes, answer streamed, saved.
- **Previous Phase 3 scene evaluation (historical):** `docs/evaluations/phase-3-live-evaluation.md` — 12 topics across the five templates on `deepseek-v4.1-flash`: 9/12 produced valid scenes passing all readability heuristics (all five templates observed); 3/12 failed with upstream provider timeouts after 3 × 120 s attempts.
- **Infrastructure:** `npm run verify:infra` verifies Neon PostgreSQL (schema, insert/get/update, plan persistence, topic hash lookup, owner history, delete/clear share, non-UUID guard, cleanup) and Redis (SET/GET, INCR/EXPIRE/TTL, rate limiter, lesson cache round-trip). The local Neon run passed all Postgres checks; Redis was skipped because `REDIS_URL` was not set locally.

## Project layout

```
src/app/                  App Router pages (/, /new, /lessons/[id], /examples/[exampleId], /library, /s/[shareId]) and API routes
src/app/styles/           Daylight editorial CSS modules (tokens, base, components, stage, landing, lesson, library)
src/components/layout/    Site header
src/components/landing/   LandingPage, LandingHero, ExampleCover, TemplatePicker
src/components/diagrams/  DiagramPlate deterministic SVG cover plates
src/components/lesson/    LessonView, mastheads, chapter rail/articles/figures, checkpoints, follow-up composer, pinned stage, theater overlay, read-along and session hooks
src/components/library/   LibraryView
src/components/theater/   Player store/provider, StageCanvas (pan/zoom/free view), viewport controls, transport, scene nodes/edges, visual blocks
src/lib/ai/               OpenAI-compatible Chat Completions adapter, AI_* config resolution, plan/scene/answer/follow-up planners and generators, prompts
src/lib/lessons/          Plan schema/validation/legacy adapter, view model, example plans, repository contract, examples, visitor cookie, topic hash, input
src/lib/scene/            Zod schema, validator, plan conformance, craft checks, ELK/custom layout, plate projection
src/lib/player/           Deterministic engine, timeline, camera helpers, player store
src/lib/client/           Streaming lesson/follow-up client, API helpers, session types, turn reducer, generation stages
src/lib/cache/            KV stores (memory, Upstash REST, RESP TCP Redis), lesson cache
src/lib/db/               PostgreSQL client/schema and PostgresLessonRepository
src/lib/http/             SSE helpers and rate limiting
docs/storyboards/         WebSocket and AI-model storyboards
docs/evaluations/         Live evaluation reports
scripts/                  Live outline-first evaluation and infrastructure verification scripts
tests/                    unit/, integration/, e2e/, fixtures/
```

## Known limitations

- Upstream model latency is variable (60–360 s per lesson in live runs). The interface stays responsive by streaming the plan and chapters first, and falls back to a written-only view if only the diagram fails. API routes declare `maxDuration = 300`; a lesson that exceeds that on Vercel is cut off by the platform (retry later or configure a longer-running host).
- Redis Marketplace provisioning on Vercel required an interactive browser terms acceptance, so the deployed site uses the PostgreSQL `topic_hash` fallback for repeat topics. The Redis adapters are implemented and verified against a real Redis server locally and activate as soon as `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` or `REDIS_URL` are present in the deployment environment.
- Share links remain public read-only until revoked; revoking returns 404 for the old URL while the lesson stays in the owner's library.
- No login, payments, or file upload.

## Licence

[MIT](LICENSE).
