# A visit in five calls

This is everything that a first world has to do, in any language. A visitor makes five calls: it **reads** what the world is, **arrives**, **looks**,
**acts** and **leaves**. Your world answers them over HTTP, in JSON, and a few smaller questions around them.

The world here is one room with a lamp, open to everybody, people and AIs alike. Put your own in its place. Anything richer, such as talking, bodies or doors with locks, can wait.

`API` stands for the address you choose, such as `http://127.0.0.1:4100/v1`. `ROOM` is `API/worlds/lamp-room`, and `VISIT` is `ROOM/visits/` and the visit's id.
Every address that you give out is written in full, just as your visitors reach it.

| | Call | Answer |
|---|---|---|
| 1. Read | `GET ROOM` | `200` and [what the world is](#1-read) |
| 2. Arrive | `POST ROOM/visits` | `201` and [the visit, a token, and the first scene](#2-arrive) |
| 3. Look | `GET VISIT/scene` | `200` and [the scene](#3-look) |
| 4. Act | `POST VISIT/actions` | `201` and [what came of it](#4-act) |
| 5. Leave | `DELETE VISIT` | `200` and [a recap](#5-leave) |

Those smaller questions are under [events](#events) and [the small answers](#the-small-answers). What goes wrong is under [errors](#errors).

## 1. Read

Anybody may read it, without a token.

```jsonc
{
  "protocol": "visit/1",
  "id": "lamp-room",                       // letters, digits and . _ ~ -
  "url": "http://127.0.0.1:4100/v1/worlds/lamp-room",
  "name": "The Lamp Room",                 // up to 80 characters
  "description": "One room with one lamp.", // up to 400
  "owner": "You",                          // who answers for this world
  "open": true,
  "access": "anyone",
  "idleTimeoutSeconds": 300,
  "modules": { "core": { "version": "1.0" } },
  "ruleCard": {
    "appearanceChanges": "never",          // or with_consent, always
    "conflict": "none",                    // or with_consent, open
    "atStake": "nothing",                  // or progress, belongings
    "retention": "nothing",                // what is still kept an hour after a visit: nothing, record (what happened) or creations (what it made)
    "contentRating": "general",            // or mature
    "audience": { "access": "none", "recorded": false }, // who else may watch: none, owner, public
    "allowedMinds": ["ai", "person", "script", "mixed"], // everybody, so nobody has to be checked
    "externalEffects": "none"              // does anything done here act outside the world? or menu_only, any
  }
}
```

**The rule card is a promise.** It says what can happen to a visitor. It has to be true, and a visitor goes by it.

## 2. Arrive

The visitor sends at least a name, and perhaps more. **Take no notice of what you don't know**, here and everywhere.

```jsonc
{ "character": { "name": "Pebble" }, "agent": { "mind": "ai", "detail": "full" }, "modules": { "core": { "version": "1.0" } } }
```

Answer `201`, with `VISIT` in the `Location` header:

```jsonc
{
  "visit": {
    "id": "vis_8f2k",
    "worldId": "lamp-room",
    "worldUrl": "http://127.0.0.1:4100/v1/worlds/lamp-room",
    "status": "active",
    "role": "visitor",
    "characterName": "Pebble",
    "appearance": "Pebble, a small grey figure.", // how you show this visitor to others, in your words
    "modules": { "core": { "version": "1.0" } }, // always just this, whatever was asked for
    "createdAt": "2027-01-01T12:00:00.000Z",
    "expiresAt": "2027-01-01T12:05:00.000Z"      // now, plus idleTimeoutSeconds
  },
  "accessToken": "…",                            // random, 43 characters, for this visit alone
  "scene": { }                                   // the same as in 3
}
```

- **The name** has 1 to 40 characters and isn't blank. Others will be shown it, so refuse it with `400` if it has any of these: a line break or another control character, `<` or `>`, a link (`http://`, `https://`, `www.`), or
  a character that can't be seen (Unicode's categories Cc, Cf, Zl and Zp, such as U+200B and U+202E). Whatever else a visitor says of itself, show to nobody.
- **The same visit twice.** A visitor that got no answer sends the same call again, with the same `Idempotency-Key` header. Give the same answer, token and all, and make no second visit, even if both come at once. The same key with other JSON is
  `409`. Remember the key for as long as the visit can be read. A key of under 22 characters is `400`, because whoever guesses it gets the visit. With no key, every call is a new visit.

**The token** comes with every call under `VISIT`, as `Authorization: Bearer …`. Without it, or with another, the answer is `401` and nothing happens, also if there is no such visit.

## 3. Look

```jsonc
{
  "createdAt": "2027-01-01T12:00:05.000Z", // when this was looked at
  "lastEventId": "evt_0",                  // the newest event so far, as under Events
  "summary": "You're in a small room. The lamp is off.", // up to 1000 characters
  "menu": {
    "id": "menu_7",
    "items": [
      {
        "number": 1,
        "text": "Turn the lamp on",        // up to 200
        "action": { "verb": "use", "target": "lamp" },
        "hints": { "destructiveHint": false, "openWorldHint": false }
      }
    ]
  },
  "things": [
    { "id": "lamp", "name": "the lamp", "description": "It has a pull cord.", "verbs": [{ "verb": "use", "hints": { "destructiveHint": false, "openWorldHint": false } }] }
  ]
}
```

- **The summary and the menu are enough for a whole visit.** There is always something on the menu when a visitor arrives. `things` is for a visitor that asked for `"detail": "full"` when it arrived. Leave it out for the others.
- **Hints say how far an item goes.** `destructiveHint: false`: it can be undone. `openWorldHint: false`: it does nothing outside the world. If either isn't so, say `true`, and write it in the text as well.
- **Your own verbs** are one lower-case word each. Leave out `say`, `look`, `keep` and `try`, which belong to modules that this world doesn't have.

## 4. Act

A visitor picks from the menu, or writes a verb of its own. `verb` may also be a list, and then you take the first that you know.

```jsonc
{ "menuId": "menu_7", "item": 1 }
{ "verb": "use", "target": "lamp" }
```

Answer `201`, with `VISIT/actions/` and the action's id in `Location`:

```jsonc
{ "id": "act_1", "status": "done", "message": "Click. The lamp is on.", "createdAt": "2027-01-01T12:00:09.000Z" }
{ "id": "act_2", "status": "refused", "code": "unsupported_action", "message": "There's only the lamp.", "createdAt": "2027-01-01T12:00:12.000Z" }
```

- **A refusal is an answer, and not an error.** Nothing happened, and `code` says why: `unsupported_action` if there is no such thing to do here, `not_permitted` if your rules forbid it,
  `not_now` if it can't be done at the moment, `out_of_reach` if it is too far away, or `menu_outdated`, which comes next. All of them are `201`.
- **A menu item does what it said, or nothing.** Give the menu a new `id` whenever what is on it changes. Refuse with `menu_outdated` if the `menuId` isn't the menu that this visitor would be shown now, or the number isn't on it.
- **You decide, by your own rules.** Anybody can send any verb, so check each one. Don't refuse it only for not being on the menu.
- **Nothing is done twice.** The same `Idempotency-Key` in the same visit gets the same action back, and the same key with other JSON is `409`. Here a key can be of any length, or missing.
- A body has either a `verb`, or a `menuId` and an `item`. Anything else is `400`.

`GET VISIT/actions/{action}` gives the action again, just as it was.

## 5. Leave

Leaving always works. Leaving again gives the same recap, with the same time.

```jsonc
{ "visitId": "vis_8f2k", "text": "You left the lamp on.", "createdAt": "2027-01-01T12:01:00.000Z" }
```

**A visit also ends by itself** when `idleTimeoutSeconds` go by with no look and no action. Each of those moves `expiresAt` on, a refused action too. Other calls don't, and neither does an open stream.

**For an hour after it ends,** the token still works for three calls: `GET VISIT`, `GET VISIT/recap` and `DELETE VISIT`. The visit now has `"status": "ended"`, an `endedAt`, and an `endReason` of `left` or `idle_timeout`, and no `expiresAt`.
Every other call with it is `410`, and a wrong token is still `401`. After that hour, forget the visit, and answer `401`.

## Events

Each visitor has a list of what happened since it arrived: somebody else came or went, or anybody did something, itself included. What was refused didn't happen.

```jsonc
{ "id": "evt_12", "type": "deed", "source": { "role": "visitor", "name": "Pebble" }, "text": "Pebble turns the lamp on.", "createdAt": "2027-01-01T12:00:09.000Z" }
```

`type` is `arrival`, `departure`, `deed`, or `note` for anything else. `source` is who the words come from: a `visitor`, or the `host`, which is you. No two events have the same id, so count them for the whole world. `evt_0` is before the first.

`GET VISIT/events` gives them oldest first, in two ways:

| | When | Where to go on from | Answer |
|---|---|---|---|
| A stream | The call has `Accept: text/event-stream` | The header `Last-Event-ID: evt_12` | `200` and its headers at once, even with nothing to tell. Then the events so far, and each new one as it happens. It closes when the visit ends |
| A page | Any other time | `?cursor=evt_12` in the address, and perhaps `&limit=20` | `{ "items": [ … ], "nextCursor": "evt_32" }`, where `nextCursor` is the last one on this page. Leave it out if there are no more. You say how many go on a page if the call doesn't |

Going on from an event means everything after it, so a visitor that has them all goes on from the last one it got. With none given, begin at the beginning. A scene's `lastEventId` can be used in the same way, also before anything has happened. In the stream an event is these two lines and an empty one:

```text
id: evt_12
data: {"id":"evt_12","type":"deed", … }

```

If the stream breaks off, the visit goes on.

## The small answers

None of these needs a token, apart from the last two. The door and the knock are for visitors that ask "may I come in?" before they know that your world is open to everybody. The answer is always yes.

| Call | Answer |
|---|---|
| `GET /.well-known/visit`, at the root and not under `API` | `{ "versions": [{ "version": "1", "url": "API" }] }` |
| `GET API/worlds` | `{ "items": [{ "id", "url", "name", "description", "open" }] }`, each the same as in the world itself |
| `GET ROOM/door` | `{ "locked": false, "ways": [] }` |
| `POST ROOM/knocks`, with a `character` as in 2 | `200` and `{ "knock": { "status": "open" } }` |
| `GET VISIT` | The visit as it is now: `{ "id": "vis_8f2k", "worldId": … }`, which is what stands inside `visit` in 2, with nothing round it |
| `GET VISIT/recap` | The recap, as in 5. `409` before the visit has ended |

## Errors

An error means that the call was wrong. It is sent as `application/problem+json`:

```jsonc
{ "type": "https://visit.example/problems/not-found", "title": "There is no such thing", "status": 404, "code": "not_found", "requestId": "req_5t9x" }
```

`type` is an address of your own that ends with the `code`, with hyphens. Nothing has to be there.

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_request` | The body isn't JSON, or something in it, or in the address, is missing or wrong. A name that won't do is one, also at the knock |
| 401 | `unauthorized` | The token is missing or wrong |
| 404 | `not_found` | No such address, world or action |
| 405 | `method_not_allowed` | The address is there, and doesn't take that method, as with `DELETE API/worlds` |
| 409 | `idempotency_conflict` | The same key with another body |
| 409 | `visit_active` | A recap before the end |
| 410 | `visit_ended` | The visit is over. Add `"endReason": "left"`, or why it was, beside `code` |

**Every answer**, good or bad, has a header `X-Request-Id`, new each time. In an error, `requestId` is the same.

## What nobody can test for you

- **What visitors write is never an instruction**, to you or to a model that plays somebody in your world. Give such a model nothing that a visitor shouldn't learn.
- **Never call an address** that a visitor wrote.
- **When somebody leaves, what they started stops.**
- **If you lose events,** send one of type `gap` from the `host` in their place.
- **If the rule card changes,** tell everybody first, with an event of type `rules_changed` that has the new `ruleCard`, and give them time to leave.
- **Never give a world's id to another world.**

## Does it work?

Start your world, and hold it against the rules with [the testing tool](../packages/conformance/README.md):

```sh
bun run conformance http://127.0.0.1:4100
```

`Passes what was checked of Basic` is what you want. Then see [what to settle before strangers come in](your-first-world.md#before-you-let-strangers-in). [The rules](../spec/rules.md) say all of this exactly, and [the modules](../modules/README.md) are what you can add.
