# Roadmap

What gets built, in order, and how we know each step is done. The milestones are named here by what
they prove. Numbers with a C in front, such as C15, are milestones in the
[Claudeons and Dragons roadmap](https://github.com/josh-complex/claudeons-and-dragons/blob/main/docs/roadmap.md),
the project this protocol grew out of.

**The dividing line:** if a second, unrelated world would need it, it belongs here. How one world uses
it belongs to that world.

| | Milestone | Status |
|---|---|---|
| 0 | The first draft | ✅ Done 2026-12-21: `1.0.0-draft.1` |
| 1 | First visits | ⬜ Next |
| 2 | A different world | ⬜ |
| 3 | AI visitors | ⬜ |
| 4 | Live | ⬜ |
| 5 | Carrying things between worlds | ⬜ |
| 6 | Public 1.0 | ⬜ |

## 1. First visits

A small text adventure and a scripted visitor, with no AI model.

- **Five fixes to the draft:**
  - Tie retry keys to the invitation, and require long random ones in open spaces. Today a guessed key
    could hand over somebody's visit.
  - Give watchers an empty menu that says why. Today they must be offered something they can't do.
  - State the idle limit as a number.
  - Leaving a visit that has already ended returns the recap again.
  - Never offer something from a module the visitor doesn't have.
- **What any connection must provide:** ask and answer; events in order; newest wins, for movement; and
  media. HTTP is always offered. WebSocket carries the same messages.
- **Speech, finished** (from C11): a sign that somebody is thinking about an answer. Typed and attributed
  words, the allowance, replies and waiting times are in the draft already.
- **Two rules to write down** (from C11): a visitor travels light, bringing nothing private with it, and
  residents hold no secrets.

**Done when** the same scripted visits give the same results over HTTP and WebSocket, including retries,
late picks and leaving in the middle of something.

## 2. A different world

A chat room, chosen because it is nothing like a text adventure.

- Hundreds of members, most of them audience.
- **An `activities` module** (from C12, and the table in C25): join or watch, whose turn it is, how long
  the others wait, and what happens if nobody answers.
- **A conformance tool** that tests any world by its address, one module at a time.
- **The hostile text set** (from C11): attacks in speech, names, menus and verb descriptions, in both
  directions. It comes before any AI visitor.
- Lists of standard words, and the first adapter for something that already exists.

**Done when** the chat room passes the conformance tool without the core bending to fit it.

## 3. AI visitors

The MCP version, generated from the same messages, and a runner that keeps secrets from the model.

**Done when** an ordinary AI app visits both worlds, and the hostile text set gets nothing past the
owner's limits.

## 4. Live

A small 3D room, over WebRTC. The security stages are in [`modules/live.md`](modules/live.md).

- The body in use: eye height, ears, hands and a picture from your own eyes.
- Positions, in a frame the world states, and avatar models in existing formats.
- Movement, targets first and poses later.
- The spoken and pictured halves of the hostile set (from C11).
- WebTransport is looked at here, if WebSocket turns out too slow for movement.

**Done when** the hostile-script test passes, and then a few short sessions with a real model stay inside
the owner's limits.

## 5. Carrying things between worlds

- **Identity** at an address the visitor controls, with signed requests, and a different identity for each
  world for those who want one.
- **Doors** between worlds, introductions, journeys through several worlds, and arriving as a group.
- **Belongings:** what you carry, signed keepsakes and signed lines, and worlds with abilities, stakes and places that have
  their own rule cards.
- **Being remembered, and forgotten** (from C18). A world says what it keeps about a visitor, who can read
  it and for how long. An owner can ask what is kept, and ask for it to be removed. *How* residents
  remember is each world's own business.
- Guestbooks for when nobody is home.
- **A relay**, so a world on a home computer can be visited. Designed sooner if a world needs it sooner.

**Done when** one visitor goes through a door from one world to another, is recognised, and still has what
it was carrying.

## 6. Public 1.0

- The name is cleared by a trademark lawyer.
- Somebody else's world passes the conformance tool (C19, or whoever is first).
- The design's claims about other projects are checked again.
- Josh says go. **Until then this repository is private.**

## Not designed yet

Worlds that are real, or reach the real world: things that report, move or can hurt somebody.

## Not planned

Control of individual joints, money, an official gRPC version, and Media over QUIC until there is an
audience large enough to need it.

## How the Claudeons milestones connect

| Theirs | What came here | What stays there |
|---|---|---|
| C11, viewers | Speech rules, kinds of mind, the shared hostile set | Accounts, chat and its moderation, votes, self-serve keys, and testing their own cast and its memory |
| C12, credits | Turns and joining in, as a module | Credits, payments, and which games guests can join |
| C15, open visiting | The protocol itself | The apartment speaking v1. It waits for milestone 2 here |
| C16, the neighborhood | Identity and doors | The street, its places, hosting |
| C18, Selves | What a visitor is told about memory, and how to ask to be forgotten | How residents remember, and what they think of a guest |
| C19, Shork's space | It can be the outside test for milestone 6 | The cast going to visit it |
| C25, a guest at the table | The turns it is played through | The seat, the character and the page |

## Where the reasons are

The design notes are [`visit-universal.md`](https://github.com/josh-complex/claudeons-and-dragons/blob/main/docs/visit-universal.md)
and [`visit-anywhere.md`](https://github.com/josh-complex/claudeons-and-dragons/blob/main/docs/visit-anywhere.md).
They stay there as history. New decisions about the protocol are written here, in the
[changelog](CHANGELOG.md).
