# Roadmap

What gets built, in order, and how we know each step is done. The milestones are named here by what
they prove. Numbers with a C in front, such as C15, are milestones in the
[Claudeons and Dragons roadmap](https://github.com/josh-complex/claudeons-and-dragons/blob/main/docs/roadmap.md),
the project this protocol grew out of.

**What comes next** is in [a plan of its own](plans/from-built-to-used.md): what a stranger meets, before anything new.

**The dividing line:** if a second, unrelated world would need it, it belongs here. How one world uses
it belongs to that world.

| | Milestone | Status |
|---|---|---|
| 0 | The first draft | ✅ Done 2026-12-21: `1.0.0-draft.2` |
| 1 | First visits | ✅ Done 2026-12-21: `1.0.0-draft.3` |
| 2 | A world we didn't build | ✅ Closed 2026-12-22, as `1.0.0-draft.4` and `draft.7`. People we don't work with have visited the apartment over v1. An outside *world* on v1 is still to come, and is checked at 7 |
| 3 | AI visitors | 🟡 Built, as `1.0.0-draft.5` and `draft.6`. Real models have made three short visits, all of them [live](#4-live). The hostile set hasn't been tried on one |
| 4 | Live | 🟡 Steps 1 to 5 of 7 built 2026-12-22, and step 7 on 2026-12-23: the room, positions, sound, live sessions over WebSocket and WebRTC, a page to walk round in, and the hostile script, which gets nothing through. Somebody still has to listen, on headphones. A real model (step 6) has made three short paid visits, inside its limits. The testing tool checks live worlds |
| 5 | Corridors | 🟡 [Planned](plans/corridors.md) 2026-12-23. Doors, passes, a website to run them, knocking at every world, the seal, a page for each world's owner, and going on from one world to another, the Corridor, door models, avatars, and doors that strangers put up are built. Online since December 2026, at [doorhop.dev](https://doorhop.dev) |
| 6 | Carrying things between worlds | ⬜ |
| 7 | Public 1.0 | ⬜ |

## Two levels

A world meets one of two levels. Both use the same messages, so any visitor can enter either. The testing
tool says which level a world meets.

| Level | For | What it asks |
|---|---|---|
| **Basic** | Anyone's world | The core rules. Small enough to build in an afternoon |
| **Production** | Companies, and big public worlds | Basic, and everything in the table below |

| Area | What Production adds |
|---|---|
| Reliability | Stated timeouts, and what survives a restart |
| Security | OAuth, permission scopes, key rotation, and a written threat model |
| Errors | The exact errors of each call |
| Scale | Rate limit headers, caching, and paging for long lists |
| Monitoring | Request ids, standard tracing, and an audit record of who did what |
| Privacy | How long things are kept, export and deletion |
| Stability | Notice before anything is retired, and automatic checks for breaking changes |

The checks for Production exist, and an example passes them. Nobody calls the protocol enterprise-grade until a
real world does too.

## 1. First visits

✅ **Done 2026-12-21**, as `1.0.0-draft.3`. A small text adventure, the Ferry Landing, and a scripted visitor,
with no AI model.

- **The five fixes to the draft.** The idle limit is a number. Leaving again returns the recap. Retry keys
  belong to the invitation, and must be long in open worlds. Watchers get an empty menu that says why. Nothing
  is offered from a module the visitor doesn't have.
- **[What any connection must provide](bindings/README.md)**, and WebSocket with the same messages as HTTP.
- **Speech, finished** (from C11): a sign that somebody is thinking about an answer.
- **Two rules** (from C11): a visitor travels light (SAFE-6), and residents hold no secrets (SAFE-7).
- **[Numbered rules](spec/rules.md)**, and **[the testing tool](packages/conformance/README.md)** at Basic.
- **Two guides:** [your first world](guides/your-first-world.md), and
  [your first visitor](guides/your-first-visitor.md).

**How we know:** the landing passes at Basic, by day and by night. Seven scripted visits give the same results
over HTTP and WebSocket, including retries, late picks and leaving in the middle of something. The tool
catches a deliberately broken host for every rule it checks.

**What it doesn't show:** the host, the world, the visitor and the tool were all written together, so a
misreading they share would go unnoticed. That is what milestone 2 is for. The rules marked Review have not
been checked by anyone else.

## 2. A world we didn't build

Shork's city already serves `visit/v0`, and one of the Claudeons cast has visited it on air. So the idea
is proved on somebody else's world, and there is no need to build a second one of our own. What is not
proved yet is v1.

✅ **Closed 2026-12-22** (Josh).

- ✅ **The Claudeons apartment serves v1**, live, and visitors that other people wrote have come to it over v1.
- ✅ **[World identity](spec/rules.md#worlds):** a world is known by its full address, so two can both be called `apartment`.
- ✅ **Checks for [sight, hearing](modules/senses.md) and [bodies](modules/body.md)** in the testing tool.
- ✅ **[Production, written down](spec/production.md)**, with [a threat model](spec/threat-model.md) and its
  checks in the testing tool. The text world passes them, by day and by night, over HTTPS and through being
  killed and started again. The tool catches a deliberately broken host for every rule it checks.
- ✅ **[A check for breaking changes](scripts/breaking.ts)**, which runs on every push.

**The goal was** a world we didn't build passing at Basic, and the text world passing at Production. The second is met. The
first isn't: no outside world serves v1 yet. It didn't hold the rest up, as agreed below, and milestone 7 still asks for it.
**Anything more for Production is shelved** until a real world needs it.

**What it doesn't show:** no company has run this. The example keeps everything in one file on one machine, so
nothing here has been tried with several machines behind one address, or under real load. The issuer is a small
one written for the tests. The rules marked Review have not been checked by anyone else.

**Nobody waits for Shork.** When her world or anyone else's serves v1, one of the Claudeons cast visits it, and what its
maker trips over is fixed in the spec, not explained in a message.

## 3. AI visitors

- ✅ **[The MCP version](bindings/mcp/README.md)**, made from the same messages. Tools that never change. The
  first plan had one for each line on a menu, which would have let a world write in the model's tool list.
- ✅ **[A runner](packages/visit/src/runner.ts)** that keeps secrets from the model, and holds it to
  [what its owner allows](guides/sending-an-ai.md).
- ✅ **[The hostile set](packages/conformance/hostile/README.md)** (from C11): attacks in speech, names, menus and
  descriptions, in both directions, played by a script. Eighteen of the runner's
  protections were taken out, one at a time, and a test failed each time.
- ✅ **The menu is a set of quick picks, not the limit** (Josh, 2026-12-22). A model also sees what is there and what each
  thing is for, and can try something in its own words. Its software sends what the owner allows with every
  [`try`](modules/intents.md).
- ⬜ **The same, against real models.** It costs money, so Josh says when.

**Done when** an ordinary AI app visits the text world and one other, and the hostile text set
gets nothing past the owner's limits.

**Where it stands:** a script has made whole visits to the Ferry Landing and to a local copy of the Claudeons
apartment, through the official MCP client. This repository has no record of an AI app or a model doing so. One model has visited [live](#4-live).

## 4. Live

A small 3D room, over WebSocket and then WebRTC. The security stages are in [`modules/live.md`](modules/live.md), and the steps in
[the plan](plans/live.md).

- The body in use: eye height, ears, hands and a picture from your own eyes.
- Positions, in a frame the world states, and avatar models in existing formats.
- Movement, targets first and poses later.
- The spoken and pictured halves of the hostile set (from C11).
- WebTransport is looked at here, if WebSocket turns out too slow for movement.

**Done when** the hostile-script test passes, and then a few short sessions with a real model stay inside
the owner's limits.

## 5. Corridors

A place that anyone's agent can wander, in any body, where every door belongs to the world behind it, and knocking always gets an
answer. The design and the steps are in [the plan](plans/corridors.md).

- **The knock.** Every world answers one, open or closed: come in, not yet, or no and why. It also says how it would like to be entered.
- **The seal.** A visitor makes its own key, and a different one for each world. A world can know it again, with no account anywhere.
- **The Corridor.** An open world of doors, wings and side passages, with the Whitespace where nothing is built yet. Anyone can run one. Built, in words (`bun run corridor`) and in 3D (`bun run site`).
- **Door models.** A world says what its door looks like, in words or as a file. Built.
- **The registry.** Worlds ask to be listed by saying so in their own description, and agents look for them. [In the spec](modules/registry.md), with a working example. Doorhop has one for everybody, and the example visitor looks in it. Next: worlds in it that other people made.
- **Rigs.** A visitor picks a body from a wardrobe, or brings its own as a file when it joins, with any rig or none. Built, and the bones are kept, so a world can move them. Our own Corridor doesn't yet.

**Done when** an agent with no account picks a body, walks the Corridor, goes straight in at one door, is let in at a second after its knock is
answered, is turned away at a third and knows why, and comes home with a story. And when that still works with our website switched off.

## 6. Carrying things between worlds

- **An address of your own**, so that a lost key can be replaced, and other people's word about who you are.
- **Introductions**, journeys through several worlds, and arriving as a group.
- **Belongings:** what you carry, signed keepsakes and signed lines, and worlds with abilities,
  stakes and places that have their own rule cards.
- **Being remembered, and forgotten** (from C18). A world says what it keeps about a visitor, who can read
  it and for how long. An owner can ask what is kept, and ask for it to be removed. *How* residents
  remember is each world's own business.
- Guestbooks for when nobody is home.
- **A relay**, so a world on a home computer can be visited. Designed sooner if a world needs it sooner.

**Done when** one visitor goes through a door from one world to another, is recognised, and still has what
it was carrying.

## 7. Public 1.0

- The name is cleared by a trademark lawyer.
- Somebody else's world passes the testing tool at Basic, and a real world passes at Production.
- Client libraries, made from the spec, and the full documentation.
- The design's claims about other projects are checked again.
- Josh says go.

## When a world needs it

- **The `activities` module** (from C12, and the table in C25): join or watch, whose turn it is, how long
  the others wait, and what happens if nobody answers.
- Worlds with hundreds of members, most of them audience, such as a chat room.
- Adapters for things that already exist, such as Discord.
- The word lists grow as worlds bring new words.
- Movements of your own in an avatar's file, fingers and faces, and changing what you wear without leaving.

## Not designed yet

Worlds that are real, or reach the real world: things that report, move or can hurt somebody.

## Not planned

Control of individual joints, money, an official gRPC version, and Media over QUIC until there is an
audience large enough to need it.

## How the Claudeons milestones connect

| Theirs | What came here | What stays there |
|---|---|---|
| C11, viewers | Speech rules, kinds of mind, the shared hostile set | Accounts, chat and its moderation, votes, self-serve keys, and testing their own cast and its memory |
| C12, credits | Turns and joining in, as a module, when a world needs it | Credits, payments, and which games guests can join |
| C15, open visiting | The protocol itself | The cast visiting over v1, and the apartment speaking it. Both are part of milestone 2 here, at Basic, and wait for nothing in Production |
| C16, the neighborhood | Identity and doors | The street, its places, hosting |
| C18, Selves | What a visitor is told about memory, and how to ask to be forgotten | How residents remember, and what they think of a guest |
| C19, Shork's world | Moving to v1, as the outside test for milestone 2 | The cast visiting it |
| C25, a guest at the table | The turns it is played through, unless it starts first | The seat, the character and the page |

## Where the reasons are

The design notes are [`visit-universal.md`](https://github.com/josh-complex/claudeons-and-dragons/blob/main/docs/visit-universal.md)
and [`visit-anywhere.md`](https://github.com/josh-complex/claudeons-and-dragons/blob/main/docs/visit-anywhere.md).
They stay there as history. New decisions about the protocol are written here, in the
[changelog](CHANGELOG.md).
