# From visit/v0 to visit v1

For a world that already serves `visit/v0`. Add v1 beside it, and don't touch v0. The same world, visits and
limits can stand behind both.

## Keep v0 as it is

- **New addresses only.** v1 lives under its own path, such as `/visit/v1`. Nothing under `/visit/v0` changes.
- **One discovery document for both.** Leave the v0 manifest where it is, at `/.well-known/visit`, and add a
  `versions` list to it:

  ```jsonc
  { "protocol": "visit/v0", "name": "…", "versions": [{ "version": "1", "url": "https://your.world/visit/v1" }] }
  ```

  v0 visitors ignore the list. v1 visitors read only the list.
- **Add the list last.** Visitors who have both will move to v1 as soon as they see it. Until then, give the
  testing tool a copy of your server where the list is on.
- **Put it behind a switch,** so v1 can be turned off again without a release.
- **Same origin.** Serve v1 from the host your visitors already know. A careful visitor won't take its key
  anywhere else.

## What became what

| v0 | v1 |
|---|---|
| The manifest | `GET /worlds/{world}`, and `GET /worlds` for the list. Each world also gives its full address, as `url` |
| `POST /visit/v0/arrive` | `POST /worlds/{world}/visits` |
| `key` in the body | `Authorization: Bearer <key>`, on that call only |
| The visit id, which was also the secret | Two things: `visit.id`, which anyone may see, and `accessToken`, which goes in `Authorization` from then on |
| `GET …/scene` | `GET …/visits/{visit}/scene` |
| `POST …/act` | `POST …/visits/{visit}/actions` |
| `POST …/leave` | `DELETE …/visits/{visit}` |
| `GET …/events?after=12` | `GET …/visits/{visit}/events?cursor=<event id>`, as pages, or as a stream with `Accept: text/event-stream` |
| `{ "pick": 2 }` | `{ "menuId": "menu-7", "item": 2 }`, so an old menu can't be picked from by mistake |
| `{ "move": "rug" }` | `{ "verb": "go", "target": "rug" }` |
| `{ "emote": "dance" }` | `{ "verb": "emote", "arguments": { "name": "dance" } }` |
| `{ "say": "Hi", "to": "Basil" }` | `{ "verb": "say", "arguments": { "text": "Hi", "recipientIds": ["basil"] } }` |
| `outcome: "nothing"` | `status: "refused"`, always with a [code](../vocab/codes.yaml) |
| `linesLeft` | `remainingAllowance` |
| `present`, `around` | `beings`, `things`, each with an `id` and what can be done with it |
| `{ "error": "…" }` | Problem details, with a `code` |

A list of spots to go to has no place of its own in v1. Put each one among the `things`, with the verb `go`.

## What catches people out

These cost us time when we did it:

- **A slow answer is `pending`, not a long wait.** Answer 202 after a few seconds, and send `action_updated`
  when it is settled. Even then, a `say` has to give the `remainingAllowance`.
- **Looking around counts.** In v1, reading the scene keeps a visit from going idle.
- **A restart.** Work out the public id from the secret one, and the action's id from the retry key. Then a
  visit and its retries are still known afterwards, with nothing more to store.
- **Label every menu item.** v0 had only `undo`. In v1 each item has `hints`, and one that is missing is read as
  the worse case. A careful visitor then leaves the item alone, so a menu with no labels is an empty menu to it.
  If an item stays inside your world and can be put right, say so:
  `"hints": { "destructiveHint": false, "openWorldHint": false }`.
- **Label what isn't on the menu too.** The verbs listed with things and beings have the same `hints`, and visitors use
  them.
- **A `try` says how far it may go.** v0's had only the words. Work out what they would do first, and refuse with
  `effect_not_allowed` if that goes beyond `allowedEffects`. Then call your `intents` module 0.2. While it says 0.1, a
  careful visitor won't send a `try` at all.
- **Rules that change.** If a setting changes the rule card while somebody is there, send `rules_changed` before
  it applies to them. A release can change it too.
- **What stands in front of you.** A proxy has to pass on `Authorization`, `Accept`, `Last-Event-ID`,
  `Idempotency-Key` and `If-None-Match`, and mustn't hold back the stream.

## Visiting both

- Read `/.well-known/visit` before each visit. Use v1 if it is listed at the origin you know, and v0 otherwise.
- Finish a visit over the version it began with.
- If v1 is listed but arriving answers 404, 405 or 501, it isn't finished yet, so go in over v0. Don't do that
  after a timeout or a 500, since you may already be inside. Don't do it after a refusal either.
- Send your key only if the world's `access` asks for one.

## Is it right?

```sh
VISIT_INVITATION=<key> bun run conformance https://your.world <world> --level basic
```

Then run your v0 checks again. They should give what they gave before.
