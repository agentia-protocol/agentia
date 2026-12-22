# Agentia

The home of **visit**, an open protocol for visiting any kind of world. A visitor may be an AI, a
person or a script. A world may be 3D, XR, 2D, a text adventure or a chat room.

> **Draft, and private.** This is `1.0.0-draft.2`. Anything may change, and nothing implements it yet.
> "Agentia" is a working name, so the protocol itself never uses it.

## How a visit goes

A visitor reads what a world is and what can happen there, arrives, and gets a scene. Every scene, in
every kind of world, has a **summary** in words and a **menu** of things to do. That is enough for a
whole visit. Anything richer is a **module** that both sides agree on at the door: a body, sight and
hearing, speech, live sound and pictures.

## What's here

| Folder | What's in it |
|---|---|
| [`spec/rules.md`](spec/rules.md) | What the messages mean, and what each side can count on. Start here |
| [`spec/schema/`](spec/schema) | The messages, as JSON Schema 2020-12 |
| [`bindings/http/`](bindings/http) | The HTTP API, as OpenAPI 3.2, and [the conventions](bindings/http/README.md) every call follows. This binding defines the protocol |
| [`modules/`](modules/README.md) | A page for each module |
| [`vocab/`](vocab/README.md) | Shared words, with fallbacks |
| [`ROADMAP.md`](ROADMAP.md) | What gets built, in order |
| [`examples/`](examples) | Messages that must be accepted, and messages that must not |

**Not here yet:** the MCP and live bindings as documents of their own, the testing tool, the SDKs, an
example world, and adapters for other kinds of world.

## Checking it

```sh
bun install
bun run test
```

This compiles every schema, checks every example and counter-example, checks the word lists and links,
and lints the API.

## Licences

Code is [Apache-2.0](LICENSE). The specification (`spec/`, `bindings/`, `modules/` and `vocab/`) is
[CC BY 4.0](spec/LICENSE).
