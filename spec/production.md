# The Production level

For companies, and for big public worlds. It is everything in [the rules](rules.md), and everything here. A
visitor can't tell the difference in how a visit goes: the messages are the same.

A host says what it promises at `GET /host`, and the [testing tool](../packages/conformance/README.md) holds it to that.
Each host picks its own numbers. What it can't do is keep them to itself.

## Reliability

| Rule | | Checked |
|---|---|---|
| RELY-1 | `GET /host` must say how long a call can take, every limit, what a restart does to visits, and how long things are kept | Tool |
| RELY-2 | Every call must be answered within `callSeconds`, and an open stream must never be silent for longer than `streamSilenceSeconds` | Tool |
| RELY-3 | After a restart, a visit must do what `restart` says: carry on with the same token, events and retry keys, or be over with `world_failed`. It must never just be gone | Tool |
| RELY-4 | An action that a restart cut off must become `unknown`, or be finished. It must never be left `pending`, or done a second time | Tool |
| RELY-5 | A host must not answer before what it did would survive a crash | Review |

## Security

| Rule | | Checked |
|---|---|---|
| SECURE-1 | Everything must go over HTTPS, and `wss` for WebSocket | Tool |
| SECURE-2 | Whoever runs a world must use OAuth 2 access tokens. The host must publish [protected resource metadata](https://www.rfc-editor.org/rfc/rfc9728), and a `401` must point to it | Tool |
| SECURE-3 | A token must be refused if it is expired, altered, unsigned, from another issuer or meant for another API | Tool |
| SECURE-4 | Each call must ask for its own scope. Without it the answer is `insufficient_scope`, and says which | Tool |
| SECURE-5 | An invitation's key must be replaceable without a gap: the new one works at once, and the old one until `previousKeyExpiresAt` | Tool |
| SECURE-6 | A revoked invitation must stop working at once, and every visit made with it must be over within a second, as `removed` | Tool |
| SECURE-7 | A host must keep only hashes of keys and tokens, and must never write one to a log | Review |
| SECURE-8 | A host's own secrets, and its issuer's signing keys, must be replaceable without ending visits | Review |
| SECURE-9 | The host must have an answer to every row of [the threat model](threat-model.md) | Review |
| SECURE-10 | A token whose audience is a world's `url` must work at that world, and at no other. Signing in isn't being invited: a world by invitation must answer `invitation_required` to an owner whose token is for the whole API | Tool |

## Errors

| Rule | | Checked |
|---|---|---|
| ERROR-1 | A call must answer only with the statuses [its page](../bindings/http/openapi.yaml) lists | Tool |
| ERROR-2 | An error must not show how the host is built: no stack traces, paths or queries | Review |

## Scale

| Rule | | Checked |
|---|---|---|
| SCALE-1 | Answers must carry the `RateLimit-*` headers where the API lists them, and they must agree with `GET /host` | Tool |
| SCALE-2 | Over a limit, the answer must be `rate_limited` with `Retry-After`. Leaving must never be limited | Tool |
| SCALE-3 | Public descriptions must have an `ETag`, and answer `304` to somebody who has it already | Tool |
| SCALE-4 | Every list must come in pages, with nothing missing and nothing twice. A cursor the host didn't make must be refused | Tool |

## Watching over it

| Rule | | Checked |
|---|---|---|
| AUDIT-1 | Every call that changes something, or reads what belongs to somebody else, must leave an audit record, whether or not it worked | Tool |
| AUDIT-2 | Audit records must hold no key or token, and nothing anybody said | Tool |
| AUDIT-3 | Nothing in the API may change or remove an audit record | Tool |
| TRACE-1 | A host must carry on the trace in [`traceparent`](https://www.w3.org/TR/trace-context/), and put its id in the audit record | Tool |

## Privacy

| Rule | | Checked |
|---|---|---|
| PRIVACY-1 | If anything is kept for longer than the hour that VISIT-9 asks for, the rule card's `retention` must not say `nothing` | Tool |
| PRIVACY-2 | A visitor must be able to get everything kept about its visit | Tool |
| PRIVACY-3 | A visitor must be able to have it erased once the visit is over. That includes its name and what it said, wherever the host keeps them | Tool |
| PRIVACY-4 | What is past its time must really be deleted | Review |

Audit records stay after an erasure, because they hold ids and no words. A host that can't defend that where it
operates should keep them for less time.

## Stability

| Rule | | Checked |
|---|---|---|
| STABLE-1 | A version must not stop being served without at least 180 days' notice: `retiresAt` in `/.well-known/visit`, and the `Deprecation` and `Sunset` headers on every answer | Tool |
| STABLE-2 | Within a major version, a host must not take anything away or change what it means | Review |

The protocol holds itself to the same thing. `bun run breaking` compares the schemas and the API with an earlier
version, and names each change that would break somebody.

## Signing in

There are two kinds of credential, and a host tells them apart by what the call needs.

| Who | Credential | Good for |
|---|---|---|
| A visit | The token from arriving | That visit |
| An owner with an invitation | The invitation's key | Arriving, and seeing the visits made with it |
| An owner who signs in | An OAuth access token with `visits:create`, for the whole API | The same, in worlds open to anyone. The owner is the token's subject, whatever the request says |
| An owner invited by the issuer | The same, for one world | The same, in that world |
| Whoever runs the world | An OAuth access token with the scopes below | The world |

| Scope | Lets somebody |
|---|---|
| `visits:create` | Arrive as themselves, and see their own visits |
| `visits:read` | See every visit, its actions and its recap |
| `visits:end` | Show a visitor out |
| `records:read` | Get everything kept about a visit |
| `records:erase` | Erase it |
| `invitations:read` | See invitations. Never their keys |
| `invitations:write` | Invite, replace a key, revoke |
| `audit:read` | Read the audit records |

- Access tokens are [JWTs](https://www.rfc-editor.org/rfc/rfc9068) signed by an issuer the host was set up to
  trust. The audience is the address of the API, such as `https://host.example/v1`, or the `url` of one world.
- **A token for one world counts as an invitation only if the host was told that this issuer decides who is invited.** Many
  issuers give a token for any address to anyone who can sign in, and that would let everybody in.
- **A token for one world changes nothing in another.** So it can't revoke, or replace the key of, an invitation that is good for
  more worlds than that one.
- **An invitation that runs out** stops new arrivals, and visits already going carry on. So does replacing its key. Revoking it
  shows them out.
- They should live for an hour or less, since a copied one works until it runs out.
- **Whoever asks for a token must only send its own secret to an issuer it already trusts.** The host's metadata
  names an issuer, and a dishonest host could name its own.

## Not settled

- **Binding tokens to a key** ([DPoP](https://www.rfc-editor.org/rfc/rfc9449)), so that a copied one is useless.
  It waits for the `home` module's keys.
- **The `RateLimit-*` headers.** They come from an early version of
  [a standard that isn't finished](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/).
  Its names have changed since, more than once. These three are widely understood, so they stay until it is
  published.
