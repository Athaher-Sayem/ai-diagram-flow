# Phase 3 — live scene-generation evaluation

Run: 2026-12-16T20:27:15.548Z · Model: OPENCODE_MODEL env (default deepseek-v4.1-flash) through OpenCode Go

**Summary:** 9/12 topics produced valid scenes; 9/12 passed every readability heuristic. Templates observed: architecture, loop, pipeline, sequence, tree.

| # | Topic | Template (expected) | Steps / Nodes | Visuals | Failure step | Answer sections | Attempts | Time | Grade |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | How Redis caching works behind the scenes | architecture (architecture) | 12 / 4 | 9 | yes | 5 (12/12) | 2 | 121.6s | pass |
| 2 | What happens when a browser loads a web page | sequence (sequence) | 10 / 8 | 6 | yes | 6 (10/10) | 1 | 91.4s | pass |
| 3 | How a WebSocket connection is established | — (sequence) | — | — | — | — | 3 | 361.1s | FAIL: provider/timeout: The AI provider took too long to respond. Please try again. |
| 4 | How OAuth 2.0 authorization code flow works | sequence (sequence) | 9 / 5 | 6 | yes | 5 (9/9) | 3 | 352.9s | pass |
| 5 | How an AI model turns a prompt into a response | — (pipeline) | — | — | — | — | 3 | 361.1s | FAIL: provider/timeout: The AI provider took too long to respond. Please try again. |
| 6 | How a CI/CD pipeline deploys a web app | pipeline (pipeline) | 11 / 8 | 9 | yes | 6 (11/11) | 2 | 142.1s | pass |
| 7 | How a for loop repeats work in a program | loop (loop) | 9 / 7 | 9 | yes | 5 (9/9) | 2 | 145.5s | pass |
| 8 | How retry with exponential backoff works | loop (loop) | 10 / 6 | 6 | yes | 6 (10/10) | 2 | 236.3s | pass |
| 9 | How HTTP status codes are grouped | tree (tree) | 9 / 9 | 8 | yes | 5 (9/9) | 1 | 115.2s | pass |
| 10 | How a file system organizes folders and files | tree (tree) | 9 / 8 | 3 | yes | 6 (9/9) | 3 | 343.4s | pass |
| 11 | How gradient descent trains a neural network | — (loop) | — | — | — | — | 3 | 361.1s | FAIL: provider/timeout: The AI provider took too long to respond. Please try again. |
| 12 | How DNS resolves a domain name | sequence (tree) | 12 / 6 | 12 | yes | 5 (12/12) | 1 | 111.6s | pass |

Each row comes from the same `generateValidatedScene` pipeline used by `/api/lessons`: schema validation, reference checks, up to two repair retries, then ELK/custom layout. Valid scenes must pass `validateScene` again after the pipeline, and the readability heuristics flag missing failure steps, missing visuals, duplicate labels, or answer sections outside 3–6.
