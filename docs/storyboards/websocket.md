# WebSocket storyboard (sequence template)

This table is the source storyboard for the hand-built WebSocket example. The scene is saved in `src/lib/scene/storyboards/websocket.ts` and plays without calling the AI.

**Blocks:** Browser (client), Open connection (process), WebSocket server (server). The Browser and server exchange messages on arches above the row; the Open connection block highlights the long-lived pipe between them.

| # | Step title | On stage | What moves | Why (side panel) | Visual / code |
| --- | --- | --- | --- | --- | --- |
| 1 | Ask for an upgrade | Browser, server enter | `GET /chat HTTP/1.1` → server | WebSocket reuses HTTP for the first handshake, so it can pass through existing web servers and proxies. | Upgrade request headers card, including `Upgrade: websocket`, `Connection: Upgrade`, `Sec-WebSocket-Key`, `Sec-WebSocket-Version: 13`. |
| 2 | Switch protocols | Browser and server active | `101 Switching Protocols` → browser | The 101 response is the exact moment the same TCP connection changes its rules. | Upgrade response headers card with `Sec-WebSocket-Accept`. |
| 3 | One connection stays open | Open connection enters and highlights with both participants | Nothing moves; the connection is now the point | Keeping one connection open removes repeated handshake latency and lets the server push updates. | Comparison table: HTTP polling vs. WebSocket (connection, who can send, fresh updates). |
| 4 | Frames flow both ways | Browser, server active | `TEXT frame: hello` → server, then `TEXT frame: hi there` → browser | Independent frames let a chat server push a new message the moment another person sends it. | Simplified text frame card (FIN, opcode, payload). |
| 5 | Ping and pong keep it alive | Browser, connection, server active | `ping` → browser, then `pong` → server | Idle connections can be dropped by networks or proxies, and ping/pong notices a dead peer before users do. | Control frame card (opcode 0x9 ping, 0xA pong). |
| 6 | The connection drops | Connection turns red; arrow breaks at arrival | `connection lost` error → browser | A WebSocket does not come back by itself, so the app has to notice the close event and decide what to do. | Close handler code: `socket.addEventListener('close', () => { scheduleReconnect(); });` |
| 7 | The browser reconnects | Connection recovers; browser and server active again | `reconnect (new GET)` → server, then `101 Switching Protocols` → browser | Reconnecting with backoff restores the live session without making the user refresh the page. | Fresh handshake card. |

**Failure case:** step 6 is the required failure step. The browser reconnects in step 7, so the story ends on recovery.
