# Outline-first — live lesson-plan and scene evaluation

Run: 2026-12-17T09:57:52.785Z · Model: OPENCODE_MODEL env (default deepseek-v4.1-flash) through OpenCode Go

**Summary:** 2/2 topics produced a valid plan + conforming scene; 2/2 passed every heuristic. Templates observed: architecture, sequence.

| # | Topic | Template (expected) | Plan (chapters / steps / checkpoints) | Scene steps / nodes | Visuals / code | Conformance issues | Craft concerns | Attempts (plan / scene) | Time | Grade |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | How Redis caching works behind the scenes | architecture (architecture) | 4 / 8 / 4 | 8 / 5 | 8 / 2 | 0 | 0 | 1 / 1 | 134.5s | pass |
| 2 | What happens when a browser loads a web page | sequence (sequence) | 4 / 8 / 4 | 8 / 5 | 8 / 1 | 0 | 0 | 2 / 2 | 208.8s | pass |

Each row runs the same pipeline as `POST /api/lessons`: `generateLessonPlan` (schema validation, repair retries, template choice) followed by `generateValidatedScene` with the plan attached (validated scene + `validateSceneAgainstPlan` conformance + one deterministic craft-review polish pass + ELK layout). The scene is re-validated independently for this report, and craft concerns are listed for transparency.
