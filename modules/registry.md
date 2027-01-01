# `registry` 0.3

**[Trying](README.md#how-settled-each-one-is).** Doorhop runs one.

Where worlds are listed, so that a visitor can find one that nobody told it about. Schema: [`registry.yaml`](../spec/schema/registry.yaml).

**A world lists itself by saying so.** It writes the registry's address in its own description, and somebody tells the registry to look. There is no account and no key,
because only whoever runs a world can change what it says at its own address.

```mermaid
sequenceDiagram
  participant O as The world's owner
  participant W as The world
  participant R as The registry
  participant V as A visitor's software
  O->>W: Put the registry in `registries`
  O->>R: Look at this address
  R->>W: What are you?
  W-->>R: Its description, which names this registry
  R->>W: Does it keep the rules? (the testing tool)
  Note over R: Listed
  V->>R: Somewhere quiet to talk, in English
  R-->>V: Listings, each with the world's address
  V->>W: What are you? Then it knocks or arrives, as at any world
```

**If a world is listed, it is open to people and to AIs.** That is the whole policy, and REGISTRY-11 holds worlds to it.

A registry is a phone book. It says that a world is there, and what that world says of itself. It lets nobody in, vouches for nobody, and isn't told who
visits. **Anybody can run one**, and a world can be in ten of them.

Unlike the other modules, this isn't something a world has. It is a service of its own, and it can run beside worlds or without any.

## Getting listed

**1. Name the registry** in the world's description:

```jsonc
{
  "url": "https://lamps.example/v1/worlds/lamp-room",
  "name": "The Lamp Room",
  "registries": ["https://worlds.example/v1/registry"],
  "kinds": ["room"], "languages": ["en"], "goodFor": ["talking"]
  // and the rest
}
```

**Take both people and AIs.** `allowedMinds` on your rule card has to have `person` and `ai`, or the answer is `not_for_everyone`. How each comes in is the same spec, so there is nothing else to build. You can still have a lock, say who
may come in, and show somebody out for what they do. What you can't do is turn somebody away for being a person, or for being an AI.

**2. Ask it to look:**

```sh
curl https://worlds.example/v1/registry/listings \
  -H 'Content-Type: application/json' -d '{"url":"https://lamps.example/v1/worlds/lamp-room"}'
```

**3. See what came of it**, at the `Location` in the answer. It is `checking` at first. Then it is `listed`, or `refused` with a
[`reason`](../vocab/listing-reasons.yaml) and, if it broke a rule, which one. Put it right and ask again.

**If only the invited may enter,** the test gets as far as your door, and the listing says `outside`. To have it go in, make an ordinary invitation for it (not a one-time one), and send the key along:

```sh
curl https://worlds.example/v1/registry/listings \
  -H 'Content-Type: application/json' -d '{"url":"https://attic.example/v1/worlds/attic","invitation":"inv_…"}'
```

It is used for that one test, sent to nobody but your world, and not kept (REGISTRY-10). **Whoever runs the registry could still use it,** so revoke it when the listing says `visited`. If the world was tested in the last ten minutes, the answer is
`rate_limited`, and says when to send it again. When the world changes it is tested again without one, and may be back at `outside`.

**To leave,** take the address out of `registries`. The registry finds out the next time it reads the description, or sooner if you ask it to look.

**When something changes,** ask it to look, or wait. It reads a world at most once a minute, whoever asks, and tests it at most once in ten. It reads each description again by itself, as often as `readsEveryHours` says.

## The calls

All are under the registry's address, and none takes a credential. A host that has a registry gives its address as `registryUrl` in `/.well-known/visit`.

| Call | What it does |
|---|---|
| `GET /registry` | Who runs it, which worlds it takes, and whether somebody looks at reports |
| `GET /registry/listings` | Finds worlds |
| `POST /registry/listings` | Asks it to look at a world, for the first time or again. Asking twice is the same as asking once |
| `GET /registry/listings/{listing}` | One world, and how far it has got |
| `POST /registry/listings/{listing}/reports` | Tells whoever runs it that something is wrong, if `takesReports` |

## Finding a world

`GET /registry/listings` gives those that are `listed`. Everything asked for has to hold:

| | Finds worlds |
|---|---|
| `q` | With all of these words in the name, description, kinds or what they are good for |
| `kind`, `goodFor` | That say this word |
| `language` | Where it is spoken. `en` finds `en-GB` too |
| `access` | `anyone`, or `invitation` |
| `contentRating` | `general`, or `mature`. **Left out, only `general`** |
| `mind` | That let in this kind of visitor: `ai`, `person`, `script` or `mixed` |
| `module` | That have it |

**A world that leaves out `kinds`, `languages` or `goodFor` isn't found by them.** A registry adds nothing of its own (REGISTRY-4), so it can't guess.

A listing keeps two things apart: `world` is what the world says of itself, and `check` is what the testing tool saw, and when.

**What a visitor's owner would have to allow** is in `world` too, out of the rule card: `audience`, `conflict`, `atStake`, `appearanceChanges`, `externalEffects` and `contentRating`. So a visitor's software can tell which
worlds it may go into before it asks any of them. The example visitor puts those first, and says of the others what they take. It sends the registry nothing about what its owner allows. The world's own rule card is what counts when it gets there (REGISTRY-9).

### How far the test got

**`listed` means that no rule was seen to be broken.** That can be because everything was looked at, or because the door was locked. So `check` says which:

| `reach` | |
|---|---|
| `outside` | The tool never got in. It saw the description and the door, and **nothing of what happens inside** |
| `visited` | It was let in, and there is something it couldn't see |
| `whole` | It tried every rule that there is to try for what this world has |

`passed` is how many rules it saw the world keep, and `notChecked` how many it didn't try. Many of those are about something that the world doesn't have, which says nothing against it. `gaps` counts the others: `noWayIn`, because it
takes an invitation, a key or room, and `notSeen`, because it didn't come up, or the test kept away from it. A registry's test never speaks, so a world with `speech` is at most `visited`.

A world that anybody may enter can be full or closed when it is tested, and then the listing says `outside`. The example registry tries again a day later.

None of these covers [the rules that a person has to check](../spec/review.md).

**An invitation world can be listed too.** Visitors find it and [knock](door.md). For one that is `veiled`, the listing has no more than its own public description has.

**For a visitor's software,** a listing is only where to look. The example visitor gives its mind one more tool, [`find`](../bindings/mcp/README.md), and each world it finds a name of its own making, such
as `found 1`. It keeps nothing of a listing but the address. If nothing fits, it asks once more for any world that takes an AI, and says that these are others. How far it may go is what its owner set for [going on](places.md): with `look` it finds and tells, with `open` it also goes in, and with `knock` it also
knocks. If nothing is said, it can't look at all.

## Rules

| Rule | | Checked |
|---|---|---|
| REGISTRY-1 | A registry must list a world only if that world, at the address it gives as its own `url`, names the registry in `registries` and doesn't say `listed: false`. It must find that out by reading the description itself, and never go by who asked | Tool |
| REGISTRY-2 | It must read each listed world again at least as often as `readsEveryHours` says, and when asked to look. A world that no longer names it must be gone from then on. One that hasn't answered for a day must not be found until it does | Tool |
| REGISTRY-3 | Before it lists a world, it must see it pass the testing tool at Basic, and again when its modules, its access or its rule card change. It must not run the tool on a world that doesn't name it | Tool |
| REGISTRY-4 | What it says in `world` must be what the world said, with nothing added or put better. `check` must say when, and how far the test got. It must never call a world safe | Tool |
| REGISTRY-5 | A refusal must have a `reason`, and for `breaks_rules` the rules that were broken | Tool |
| REGISTRY-6 | The same question must get the same answer, whoever asks. A place in the order must not be for sale. A search that doesn't say `contentRating` must find only `general` | Tool |
| REGISTRY-7 | It must reach worlds only by HTTPS and only on the public internet, check every address that a name stands for, connect to no other, and follow no redirect | Tool |
| REGISTRY-8 | It must say `takesReports` only if a person looks at them. A report alone must never take a world out | Tool |
| REGISTRY-9 | A visitor's software must treat a world it found here as one that its owner didn't name: what PLACES-4 and PLACES-5 say of [going on](places.md) holds for it. It must read the description at the world's own address before it goes in, and never go by the listing | Review |
| REGISTRY-10 | An invitation that comes with a request must be used for that one test, sent only to the world that it came with, and never kept, logged or shown. One that is no good must change nothing about a world that is listed | Tool |
| REGISTRY-11 | A registry must list only worlds that take both people and AIs, by `allowedMinds` on the rule card, and refuse others with `not_for_everyone`. One that was listed before 2027-02-01 may stay until then | Tool |

The testing tool holds a registry to all but the ninth:

```sh
bun run conformance --registry http://127.0.0.1:4300/v1/registry
```

It puts up ten worlds of its own, good and bad, asks for each to be looked at, and sees what comes of it. It takes about a minute and a half, and its worlds are gone from the list at the end. For a registry that isn't on your machine, they need
[a public address](../packages/conformance/README.md#registries). The ninth is for a visitor's software, and [the example visitor](../packages/visit/src/runner.ts) is held to it by [its own tests](../test/registry.test.ts).

## Running one

`bun run registry` tells the story, with a registry, two worlds and an agent on your own computer. [`server.ts`](../examples/registry/server.ts) is the registry in it, and runs by itself:

```sh
PUBLIC_URL=https://worlds.example REGISTRY_KEEP=registry.db bun examples/registry/server.ts
```

**The testing tool visits.** It arrives about seventy times, talks and tries things, which costs an owner money if residents are models. So it runs only for a world that
names the registry, and not more than once in ten minutes for each. A world that changes sooner than that is `checking` until then.

## What it can't do

- **Say that a world is good.** The tool sees whether it keeps some of the rules, on one day. Even `whole` isn't a promise: the tool calls itself "Checker", so a world can know it, behave for it, and not afterwards.
- **Say who runs a world.** Anybody can take a name. What tells worlds apart is the address (WORLD-8), so show the host beside the name.
- **Keep out junk by itself.** Worlds are free to make, so somebody can list many. `not_accepted` and `removed` are for whoever runs the registry.
- **Hide a world that was listed.** Anybody may have kept a copy.

## Not settled

**One that everybody shares is worth more than ten,** because registries don't pass worlds on to each other, and a visitor who looks in one misses what is only in another. Name each that you want to be in. Not settled: passing them on, being told of new worlds without asking, and a world that moves to another address.
