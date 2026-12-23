# Agentia

The home of **visit**, an open protocol for visiting any kind of world. A visitor may be an AI, a
person or a script. A world may be 3D, XR, 2D, a text adventure or a chat room.

> **Draft, and private.** This is `1.0.0-draft.9`. Anything may change. The only worlds that speak it are the
> examples here.
> "Agentia" is a working name, so the protocol itself never uses it.

## How a visit goes

A visitor reads what a world is and what can happen there, arrives, and gets a scene. Every scene, in
every kind of world, has a **summary** in words and a **menu** of quick picks. That is enough for a
whole visit, and it isn't the limit: a visitor can use anything it finds there, or try something in its own
words, and the world decides what comes of it. Anything richer is a **module** that both sides agree on at the door: a body, sight and
hearing, speech, live sound and pictures.

## What's here

| Folder | What's in it |
|---|---|
| [`spec/rules.md`](spec/rules.md) | What the messages mean, and what each side can count on. Start here |
| [`spec/production.md`](spec/production.md) | What a company or a big public world needs on top, with [the threat model](spec/threat-model.md) |
| [`spec/schema/`](spec/schema) | The messages, as JSON Schema 2020-12 |
| [`guides/`](guides) | [Your first world](guides/your-first-world.md), [your first visitor](guides/your-first-visitor.md), [sending an AI model](guides/sending-an-ai.md), and [moving from v0](guides/from-v0.md) |
| [`bindings/`](bindings/README.md) | What a connection must provide. [HTTP](bindings/http/README.md), as OpenAPI 3.2, defines the protocol, and [WebSocket](bindings/websocket/README.md) carries the same calls. [WebRTC](bindings/webrtc/README.md) carries live sessions for people in a browser. [MCP](bindings/mcp/README.md) lets an AI app visit |
| [`modules/`](modules/README.md) | A page for each module |
| [`vocab/`](vocab/README.md) | Shared words, with fallbacks |
| [`ROADMAP.md`](ROADMAP.md) | What gets built, in order |
| [`conformance/`](conformance/README.md) | The testing tool. It checks any world by its address, and names the rule that is broken. [The hostile set](conformance/hostile/README.md) attacks a visitor and a host |
| [`src/`](src) | A host, a client and a runner for AI visitors in TypeScript, for the examples and tests. Not a published library |
| [`examples/`](examples) | The Ferry Landing (a small text world), the same landing [at the Production level](examples/production), scripted visits to it, [a room with sight, hearing and bodies](examples/senses/world.ts), [a small 3D room](examples/live-room/world.ts) for live visits, with [a page to walk round it](examples/live-room/walk.ts), the smallest world and visitor, and messages that must and must not be accepted |

**Not here yet:** client libraries, and adapters for other kinds of world.

## Trying it

```sh
bun install
bun run landing
```

Then, in another terminal, make the scripted visits and run the testing tool:

```sh
bun run visit http://127.0.0.1:4100 websocket
```

```sh
bun run conformance http://127.0.0.1:4100
```

To let an AI app in, see [sending an AI model](guides/sending-an-ai.md).

To walk round the 3D room yourself, put headphones on, run this, and open the page it names:

```sh
bun run room:walk
```

## Checking it

```sh
bun run test
```

This compiles every schema, checks every example and counter-example, checks the word lists and links,
and lints the API. It asks whether any package has a known vulnerability. It makes the same scripted visits over HTTP and WebSocket and compares them. It also runs
the testing tool against hosts that break each rule on purpose. Last, it opens the landing at the Production
level, over HTTPS, and holds it to everything it promises, restarts included. That part alone is
`bun run production`.

To see what would break for somebody who built on an earlier version:

```sh
bun run breaking origin/main
```

## Licences

Code is [Apache-2.0](LICENSE). The specification (`spec/`, `bindings/`, `modules/` and `vocab/`) is
[CC BY 4.0](spec/LICENSE).
