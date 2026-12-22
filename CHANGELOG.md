# Changelog

## Unreleased

- The [roadmap](ROADMAP.md). The protocol's milestones moved here from the Claudeons and Dragons roadmap,
  including the shared halves of its milestones 11, 12, 16, 18, 19 and 25.
- `activities` and `memory` join the planned modules.
- Two levels, Basic and Production, planned. Milestone 2 is now a world we didn't build, on v1, in place of a
  chat room.

## 1.0.0-draft.1 (2026-12-21)

The first draft, taken from `visit/v0` 0.18.7 and the design notes behind it. What is different from v0:

- **Paths name things, not actions.** Arriving creates a visit, acting creates an action, and leaving
  deletes the visit. A host may serve several spaces.
- **Keys are in the `Authorization` header**, not the body. A visit's id is no longer its secret. A
  separate token is.
- **Modules** replace the yes/no fields (`look`, `keep`, `try`, `guestSpeech`).
- **Every action has one shape:** a pick from a menu, or a verb on something with arguments.
- **A pick names its menu**, so a late pick can't do something else.
- **`refused`** is what v0 called `nothing`, and it always comes with a reason from a shared list.
- **Errors are problem details** (RFC 9457).
- **Every event says who its words are by**, including the audience and the world outside.
- **Things say which verbs they take**, with hints in the names MCP uses.
- **The core has nothing left of one world.** Spots, poses and fixed emotes are gone. Colours are named
  by the visitor.
- **New modules:** `body`, `sight`, `hearing`, `speech`, `intents` and `live`.

Known gaps: signed identity, places and doors, belongings, the MCP and live binding documents, and
permanent addresses for schemas and problem types, which wait for a domain.
