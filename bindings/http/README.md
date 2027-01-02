# The HTTP API: conventions

What every call has in common. The calls themselves are in [`openapi.yaml`](openapi.yaml). For a first world, [a visit in five calls](../../guides/five-calls.md) is enough.

## Addresses

Things, not actions: plural nouns in lower case, with hyphens. What belongs to something sits under it.

| Address | Owned by | Credential |
|---|---|---|
| `/host`, `/worlds`, `/worlds/{world}` | The host, and the world | None |
| `/registry/...` | Whoever runs the [registry](../../modules/registry.md) | None |
| `/worlds/{world}/visits/{visit}/...` | The visit | The visit's token |
| `/worlds/{world}/visits` | Whoever runs the world | An invitation can arrive and see its own visits, and so can an owner who signs in |
| `/worlds/{world}/removals` | The home of the world's owner | A token that home signed, in worlds with [`home`](../../modules/home.md) |
| `/worlds/{world}/invitations`, `/worlds/{world}/audit-records` | Whoever runs the world | An OAuth access token, at Production |

## Methods and answers

| Call | Answer |
|---|---|
| `GET` | `200`. `304` if you sent an `ETag` and nothing has changed |
| `POST` | `201` with `Location`. `202` if it isn't finished yet |
| `DELETE` | `200` with what is left, or `204`. Doing it again is not an error |

There is no `PUT` or `PATCH` yet, because nothing in this draft can be edited in place.

## Sending a file

A body is JSON. The one exception is arriving in a world with [`avatar`](../../modules/avatar.md#a-file-of-your-own), which also takes `multipart/form-data`: the JSON in a part called `visit`, and the file in one called
`avatar`. A world without that module answers `invalid_request`. `bodyBytes` is the limit for the JSON, and the module's `maxBytes` for the file. The same `Idempotency-Key` with another
file is `idempotency_conflict`.

## Names

Fields are `camelCase`. Times end in `At` and are UTC. Numbers with a unit say it: `waitSeconds`,
`heightMeters`. Fixed words are `snake_case`. Ids are opaque: don't take them apart.

**An id belongs to its host.** To keep or compare a world, use its `url`: the `url` from `/.well-known/visit`, then
`/worlds/` and the id. A visit gives it as `worldUrl`.

## Errors and refusals

- **An error** means the call was wrong or couldn't be served. It is
  [problem details](https://www.rfc-editor.org/rfc/rfc9457) with a `code` from
  [`codes.yaml`](../../vocab/codes.yaml), and nothing happened. The one exception is `host_failed` (500): the
  host broke, and can't say. Send the call again with the same key.
- **A refusal** means the world said no. The action is made, with `status: refused` and a `code`.

The address in `type` is a placeholder until the protocol has a home of its own.

## Doing things once

Send an `Idempotency-Key` with every `POST` that takes one. After a timeout, send the same call with the
same key.

To arrive in a world open to anyone, the key must be long and random: at least 22 characters. Whoever knows it
can collect the visit's token.

Some calls don't take one. A live session's ticket works once, so ask for a new ticket. A removal, a listing and a report can be sent as often as you like.

## Lists

`limit` and `cursor`. A page has `items`, and `nextCursor` if there is more. There is no total, because
counting is slow and the number would be out of date.

## Levels

`x-level` on each call says who must serve it.

| | Basic | Production |
|---|---|---|
| Calls marked `basic` | Yes | Yes |
| Calls marked `production` | If it likes | Yes |
| `X-Request-Id` | Yes | Yes |
| `ETag` on public descriptions | If it likes | Yes |
| `RateLimit-*` headers | If it likes | If it likes |
| `Retry-After` on `429` and `503` | Yes | Yes |
| `WWW-Authenticate` with `resource_metadata` | If it likes | Yes |
| `traceparent` carried on | If it likes | If it likes |
| `Deprecation` and `Sunset` on a version being retired | If it likes | Yes |

The rest is in [the Production level](../../spec/production.md).
