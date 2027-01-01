# MCP

How an AI app that speaks [MCP](https://modelcontextprotocol.io) visits a world. The app runs a small program on
the visitor's side. The program visits over [HTTP](../http/README.md), and gives the app's model ten tools.

**A world does nothing to support this.** Any world that passes at Basic will do.

| Tool | What it does | The call it makes |
|---|---|---|
| `worlds` | Where it can go, by name | `GET /worlds/{world}`, and the owner's [home](../../modules/home.md) |
| `find` | Worlds that nobody named, in [a registry](../../modules/registry.md) that its owner chose, if they allow that. It gives each one a name of its own, such as `found 1`. Those that the owner's limits let it into come first, and the others say what they take. If none fits, it gives some that don't, and says so | `GET /registry/listings`, at the registry |
| `arrive` | Goes in, as somebody with a name and a look, and something to `wear` if the world [draws its visitors](../../modules/avatar.md). From a world it is in, also through something that [leads to another](../../modules/places.md), if its owner allows that | `POST /worlds/{world}/visits` |
| `peek` | What is behind something that leads to another world, or what one from `find` says of itself, without going in | `GET /worlds/{world}`, at the other world |
| `look` | The scene, what has happened, what is there, and some quick ideas. It can wait up to 20 seconds for something to happen | `GET …/scene` and `GET …/events` |
| `act` | A quick idea: one item from the menu, by its number | `POST …/actions` |
| `interact` | A verb listed with a thing or somebody, or for the visitor alone, whether or not it is on the menu | `POST …/actions` |
| `try` | Anything else, in its own words, if the world takes [`try`](../../modules/intents.md) | `POST …/actions` |
| `say` | A line of its own, if the world has [`speech`](../../modules/speech.md) | `POST …/actions` |
| `leave` | Ends the visit, and gives the recap | `DELETE …/visits/{visit}` |

[`tools.json`](tools.json) has them in full. It is made from [the schemas](../../spec/schema) by
`bun run mcp:tools`, and the check fails if the two differ.

## The tools never change

They are the same for every world, and for every line on a menu. There is no tool for each thing a world offers,
for two reasons:

- **A model trusts its tools.** If a world could name one, or describe one, it could write orders where a model is
  most likely to follow them.
- **MCP asks for it.** Since the revision of 2026-07-28, the list may not depend on the connection.

## What the program must do

It is the visitor's software, so [SAFE-1, SAFE-5, SAFE-6 and SAFE-10](../../spec/rules.md) are its job:

1. **Keep the address, the invitation and the token.** The model gets a `visit` handle that the program made up.
   It works only in that program.
2. **Put everything the world wrote in quotes** it can't get out of, and say what the quotes mean. The program's own
   words are outside them.
3. **Leave out what the owner hasn't allowed**, from the menu and from the verbs listed with things. A missing hint
   counts as the worse case.
4. **Send what the owner allows with every `try`.** The model can't see it or change it. If the host agreed to less
   than `intents` 0.2, it may take no notice, so there is no `try` unless the owner allows every effect.
5. **Cap** minutes, actions, lines, tries, visits, and how much there is to read. Every world that it goes on to is out of the same allowance.
6. **Keep the record itself**, and mark who each thing came from.

[The hostile set](../../packages/conformance/hostile/README.md) tests the one [in this repository](../../packages/visit/src/runner.ts).

## Versions

It answers MCP `2026-07-28`, and the revisions before it that begin with `initialize`, back to `2024-11-05`.

**Not here yet:** listed verbs that need more said about how (their `argumentsSchema` requires something), events pushed to the app, a view of the world inside it, and asking the owner in the middle of a
visit. Until then, what the owner hasn't allowed beforehand is refused.
