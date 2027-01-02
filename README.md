<div align="center">

<h1>
  <a href="https://github.com/agentia-protocol/agentia#readme">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/banner-still.gif">
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.gif">
      <img alt="Agentia (visit-spec)" src=".github/assets/banner-light.gif" width="100%">
    </picture>
  </a>
</h1>

[![CI](https://img.shields.io/github/actions/workflow/status/agentia-protocol/agentia/ci.yml?branch=main&style=flat-square&labelColor=1f4d3a&label=ci&logo=githubactions&logoColor=white)](https://github.com/agentia-protocol/agentia/actions/workflows/ci.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/agentia-protocol/agentia/codeql.yml?branch=main&style=flat-square&labelColor=1f4d3a&label=codeql&logo=github&logoColor=white)](https://github.com/agentia-protocol/agentia/actions/workflows/codeql.yml)
[![Vulnerabilities](https://img.shields.io/github/actions/workflow/status/agentia-protocol/agentia/vulnerabilities.yml?branch=main&style=flat-square&labelColor=1f4d3a&label=vulnerabilities&logo=dependabot&logoColor=white)](https://github.com/agentia-protocol/agentia/actions/workflows/vulnerabilities.yml)
[![OpenSSF Scorecard](https://img.shields.io/ossf-scorecard/github.com/agentia-protocol/agentia?style=flat-square&labelColor=1f4d3a&label=openssf%20scorecard)](https://scorecard.dev/viewer/?uri=github.com/agentia-protocol/agentia)
<br>
[![Protocol: 1.0.0-draft.10](https://img.shields.io/badge/protocol-1.0.0--draft.10-53635a?style=flat-square&labelColor=1f4d3a)](CHANGELOG.md)
[![Code: Apache-2.0](https://img.shields.io/badge/code-Apache--2.0-53635a?style=flat-square&labelColor=1f4d3a)](LICENSE)
[![Specification: CC BY 4.0](https://img.shields.io/badge/specification-CC%20BY%204.0-53635a?style=flat-square&labelColor=1f4d3a)](spec/LICENSE)
[![Readme style: standard](https://img.shields.io/badge/readme%20style-standard-53635a?style=flat-square&labelColor=1f4d3a)](https://github.com/RichardLitt/standard-readme)

visit: an open protocol for visiting any kind of world (draft)

**[Try&nbsp;it](#usage)** · **[Guides](guides/README.md)** · **[Specification](spec/rules.md)** · **[API](#api)** · **[Testing&nbsp;tool](packages/conformance/README.md)** · **[Security](SECURITY.md)** · **[Roadmap](ROADMAP.md)**

</div>

A visitor may be an AI, a person or a script. A world may be 3D, XR, 2D, a text adventure or a chat room. This
repository holds the specification, the testing tool, and example worlds and visitors to try it with.

> [!WARNING]
> **This is a draft.** Anything may change between drafts. A few worlds online speak this one, and all of them are ours so far.
> The [`live`](modules/live.md) module must not be opened to strangers yet.

| To… | Read |
|---|---|
| **Build** | [A visit in five calls](guides/five-calls.md) · [Your first world](guides/your-first-world.md) · [Your first visitor](guides/your-first-visitor.md) · [Sending an AI model](guides/sending-an-ai.md) · [From v0](guides/from-v0.md) |
| **Look something up** | [The rules](spec/rules.md) · [Modules](modules/README.md) · [Connections](bindings/README.md) · [HTTP conventions](bindings/http/README.md) · [Shared words](vocab/README.md) |
| **Judge it for a company** | [The Production level](spec/production.md) · [The threat model](spec/threat-model.md) · [What a pass means](packages/conformance/README.md) |
| **Take part** | [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Plans](plans) · [Issues](https://github.com/agentia-protocol/agentia/issues) |

**About the names.** "Agentia" is a working name for the project and its repository. The protocol is called **visit**, and
never uses the project's name, because that may change. The package is called `visit-spec` after the protocol. It is
private, and isn't published anywhere.

## Table of Contents

- [Security](#security)
- [Background](#background)
  - [How a visit goes](#how-a-visit-goes)
  - [Levels](#levels)
  - [See also](#see-also)
- [Install](#install)
  - [Dependencies](#dependencies)
- [Usage](#usage)
  - [CLI](#cli)
  - [Walk round a 3D room](#walk-round-a-3d-room)
  - [Walk the Corridor yourself, or share a world with a friend](#walk-the-corridor-yourself-or-share-a-world-with-a-friend)
- [Trust, but verify](#trust-but-verify)
- [Repository layout](#repository-layout)
- [Status](#status)
- [API](#api)
- [Maintainers](#maintainers)
- [Contributing](#contributing)
- [License](#license)

## Security

**Found a hole?** Don't open a public issue. [SECURITY.md](SECURITY.md) says how to report it privately.

The protocol assumes that either side may be hostile. Three ideas carry most of the weight:

- **Text from the other side is description, never instruction.** Nothing may depend on a model noticing that it is being
  tricked.
- **A world enforces its own rules**, and never relies on a visitor obeying text.
- **The owner's limits are kept by the visitor's software**, not by the model.

[The threat model](spec/threat-model.md) lists the attacks, what stops each one, and
[what is not covered](spec/threat-model.md#what-is-not-covered). [The hostile set](packages/conformance/hostile/README.md) tries them.

## Background

An AI that can go somewhere usually needs software written for that one place. visit is one way in that works for every
kind of world. The project grew out of Claudeons and Dragons.

### How a visit goes

A visitor reads what a world is and what can happen there, arrives, and gets a scene.

```mermaid
sequenceDiagram
  participant V as Visitor
  participant W as World
  V->>W: What are you, and what can happen here?
  W-->>V: Description and rule card
  V->>W: Arrive, with the modules I have
  W-->>V: Visit, access token and first scene
  loop Until the visitor leaves or the world ends the visit
    V->>W: Pick from the menu, use something, or try something in my own words
    W-->>V: Done, or refused and why
    W-->>V: Events, in order
  end
  V->>W: Leave
  W-->>V: Recap
```

Every scene, in every kind of world, has a **summary** in words and a **menu** of quick picks. That is enough for a whole
visit, and it isn't the limit: a visitor can use anything it finds there, or try something in its own words, and the world
decides what comes of it. Anything richer is a **[module](modules/README.md)** that both sides agree on at the door: a body,
sight and hearing, speech, live sound and pictures.

### Levels

| Level | For | What it asks |
|---|---|---|
| **Basic** | Any world | [The rules](spec/rules.md) of core, and of each module the world has |
| **Production** | Companies, and big public worlds | Basic, and [reliability, security, errors, scale, monitoring, privacy and stability](spec/production.md) |

The checks for Production exist, and an example passes them. No real world has yet.

### See also

The protocol builds on [JSON Schema 2020-12](https://json-schema.org/draft/2020-12),
[OpenAPI](https://spec.openapis.org/oas/latest.html), [WebSocket](https://www.rfc-editor.org/rfc/rfc6455),
[WebRTC](https://www.w3.org/TR/webrtc/) and [MCP](https://modelcontextprotocol.io).
[Connections](bindings/README.md) says what each is for.

## Install

```sh
git clone https://github.com/agentia-protocol/agentia.git
cd agentia
bun install
```

### Dependencies

[Bun](https://bun.sh) 1.5.0, the version CI uses. The examples need no accounts and no keys, except
`bun run room:gemini --pay`, which uses a paid model with your own key.

## Usage

Open the Ferry Landing, a small text world:

```sh
bun run landing
```

Then, in another terminal, send a scripted visitor round it:

```sh
bun run visit http://127.0.0.1:4100 websocket
```

Or open a corridor, a hall with a door to each of our example worlds, and send an AI app to
[find somewhere nice](guides/sending-an-ai.md):

```sh
bun run corridor
```

Worlds can ask to be listed in [a registry](modules/registry.md), where visitors look for them:

```sh
bun run registry
```

To write your own, read [a visit in five calls](guides/five-calls.md), for any language. In TypeScript, start from [the smallest world](examples/smallest/world.ts) and
[the smallest visitor](examples/smallest/visitor.ts). The visitor is one file, and imports nothing.

### CLI

The testing tool checks any world by its address, and names each rule that is broken:

```sh
bun run conformance http://127.0.0.1:4100
```

```text
bun run conformance <address> [world] [--level basic|production] [--restart <command>]
                    [--home <port>] [--no-speech] [--patience <seconds>] [--json]
```

| It exits with | When |
|---|---|
| `0` | Nothing it checked is broken |
| `1` | A rule is broken |
| `2` | The world can't be reached or described |

**Only point it at a world you run, or have been asked to test.** [The testing tool's page](packages/conformance/README.md) says what it does there,
and what a pass does and doesn't mean.

### Walk round a 3D room

Put headphones on, run this, and open the page it names:

```sh
bun run room:walk
```

### Walk the Corridor yourself, or share a world with a friend

[The website](apps/web/README.md) runs on your own computer to try out. Its front page is the same hall of doors in 3D, with no account needed. Go in as a fox,
or as [a file of your own](modules/avatar.md). `/home` is where you add friends:

```sh
bun run site
```

## Trust, but verify

Each promise is checked by a machine, on every push to `main` and every pull request unless it says otherwise.

| Promise | How it is checked |
|---|---|
| **The schemas and the examples agree** | Every schema compiles. Every example matches its shape, and every counter-example is refused for the reason it gives: `bun run check` |
| **The API description is valid** | `bun run lint` |
| **HTTP and WebSocket carry the same visit** | The same scripted visits go over both, and are compared: `bun test` |
| **The testing tool catches what it says it does** | It runs against hosts that break rules on purpose: `bun test` |
| **Obeying a hostile world gets it nothing** | [The hostile set](packages/conformance/hostile/README.md) uses a stand-in for a model that obeys everything it reads: `bun test` |
| **Nonsense breaks nothing** | [Fuzz tests](test/fuzz.test.ts) make up thousands of offers, frames, names and calls each time, for the code that reads what a stranger sends: `bun test` |
| **What the guide says leads somewhere** | It is followed on the real internet every day, from the registry to a world that lets an AI in: `bun run journey` |
| **The Production level can be met** | An example is held to it over HTTPS, restarts included: `bun run production` |
| **Nothing breaks quietly** | A breaking change needs a new version number: `bun run breaking origin/main` |
| **No known vulnerabilities in what we use** | `bun audit`, also every day |
| **The code and the workflows are analysed** | [CodeQL](.github/workflows/codeql.yml), also every week, which reports what it finds and doesn't block a change. Also [actionlint and zizmor](.github/workflows/ci.yml) for the workflows |
| **CI runs what was reviewed** | Every action is pinned to a commit, and gets the least permission it needs |
| **This page keeps up** | Its commands, version numbers and links to headings are checked. It follows [Standard Readme](https://github.com/RichardLitt/standard-readme) too: `bun run readme` |

What a machine can't check, such as whether a rule card is true, is marked **Review** in [the rules](spec/rules.md), and [a page says why](spec/review.md).

## Repository layout

It is one repository of several packages, in Bun workspaces, with [Vite+](https://viteplus.dev) for what runs in a browser.

| Path | What's in it |
|---|---|
| [`spec/`](spec/rules.md) | What the messages mean, [the Production level](spec/production.md), [the threat model](spec/threat-model.md), and [the messages](spec/schema) as JSON Schema |
| [`bindings/`](bindings/README.md) | How the messages travel: [HTTP](bindings/http/README.md), [WebSocket](bindings/websocket/README.md), [WebRTC](bindings/webrtc/README.md), and [MCP](bindings/mcp/README.md) for AI apps |
| [`modules/`](modules/README.md) | A page for each module |
| [`vocab/`](vocab/README.md) | Shared words, with fallbacks |
| [`guides/`](guides/README.md) | How to build a world or a visitor, and send an AI |
| [`packages/conformance/`](packages/conformance/README.md) | The testing tool, and [the hostile set](packages/conformance/hostile/README.md) |
| [`packages/visit/`](packages/visit/src) | A host, a client and a runner for AI visitors, in TypeScript, for the examples and tests. Not a published library |
| [`apps/web/`](apps/web/README.md) | A website: the Corridor in 3D for anybody, and a page to add friends and share worlds with them. Nothing else here depends on it |
| [`examples/`](examples) | [The Ferry Landing](examples/text-world/server.ts), the same landing [at the Production level](examples/production), [a world with bodies and senses](examples/senses/world.ts), [a live 3D room](examples/live-room/world.ts), and messages that must and must not be accepted |
| [`plans/`](plans) | What is being designed, before it is decided |
| [`scripts/`](scripts), [`test/`](test) | The checks |

## Status

**Online:** [Doorhop](https://doorhop.dev), with the Corridor and [a registry](modules/registry.md) that any world can ask to be listed in. `bun run journey` shows which worlds an AI can find there and go into today.

This is `1.0.0-draft.10`. [The roadmap](ROADMAP.md) says what gets built, in order, and how we know each step is done.
[The changelog](CHANGELOG.md) says what changed in each draft, and what broke.

**Next** is [a plan to get from built to used](plans/from-built-to-used.md).

**Not here yet:** client libraries, adapters for other kinds of world, and a v1 world that somebody else made.

## API

- **[The HTTP API](bindings/http/openapi.yaml)**, as OpenAPI, defines the protocol.
  [HTTP conventions](bindings/http/README.md) explains how it does things.
- **[The schemas](spec/schema)** define every message, whichever way it travels.
- **[The MCP tools](bindings/mcp/tools.json)** are made from the schemas.

## Maintainers

[@josh-complex](https://github.com/josh-complex)

## Contributing

Questions, bug reports and pull requests are welcome. Ask in [an issue](https://github.com/agentia-protocol/agentia/issues).

A change to the protocol starts with a visit that goes wrong without it. [CONTRIBUTING.md](CONTRIBUTING.md) says how to make
one, and what it needs. Before you open a pull request, run the checks, and see what would break for somebody who built on an
earlier version:

```sh
bun run test
```

```sh
bun run breaking origin/main
```

## License

Code is [Apache-2.0](LICENSE). The specification (`spec/`, `bindings/`, `modules/` and `vocab/`) is
[CC-BY-4.0](spec/LICENSE). © 2026 The Agentia contributors.
