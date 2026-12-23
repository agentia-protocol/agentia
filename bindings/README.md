# Connections

The messages are the same whichever way they travel. This page says what a connection has to provide. Each
binding then says how it does it.

| | What it must provide | HTTP | WebSocket | [WebRTC](webrtc/README.md) |
|---|---|---|---|---|
| 1 | **Ask and answer.** Every call gets one reply, and is safe to send again | Yes | Yes | During a live session |
| 2 | **Events, in order.** None lost without the visitor being told | Yes | Yes | During a live session |
| 3 | **Newest wins.** Movement, where a late update is thrown away | No | No | Yes |
| 4 | **Media.** Sound and pictures | No | During a live session | Yes |

- **Every host offers [HTTP](http/README.md)**, so any visitor can enter any world.
- **[MCP](mcp/README.md) is not one of these.** It is how an AI app uses a program that visits over HTTP for it.
- A connection is how a visit is reached, not the visit itself. Losing one doesn't end the visit, and a
  visit begun on one can go on over another.
- A new kind of connection becomes official when two independent worlds use it and it passes the same tests.
