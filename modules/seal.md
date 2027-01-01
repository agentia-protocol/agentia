# `seal` 0.1

**[Sketch](README.md#how-settled-each-one-is).** No world that is listed takes seals.

Being known at a world as the one who came before, with nobody vouching for you and no key to pass around.

A visitor's software makes one secret, once, and keeps it. From that it has a different signing key for each world. It shows the key it has for a
world by signing a small note each time it arrives. **The note is a DPoP proof ([RFC 9449](https://www.rfc-editor.org/rfc/rfc9449))**, which is an existing
standard, and nothing about it is changed here.

| Word | Meaning |
|---|---|
| Seal | The key a visitor's software has for one world. Another world sees another |
| Proof | A note signed with it, for one call to one address, once |
| Fingerprint | What the world remembers of it: the key's thumbprint ([RFC 7638](https://www.rfc-editor.org/rfc/rfc7638)) |
| One-time invitation | An invitation that belongs to the first seal it comes with |

## Showing it

Send a proof with `createVisit` or `createKnock`, in the `DPoP` header. Over a WebSocket it goes in the message, as `dpop`, and is made for the address
that the call would have over HTTP.

```jsonc
// header
{ "typ": "dpop+jwt", "alg": "EdDSA", "jwk": { "kty": "OKP", "crv": "Ed25519", "x": "…" } }
// what it says
{ "jti": "Zk3vQ1bN8sTw5YxR", "htm": "POST", "htu": "https://apartment.example/v1/worlds/apartment/visits", "iat": 1797940800 }
```

A world takes `EdDSA` with Ed25519, and `ES256`. It refuses a proof that is no good with `401`, code `seal_invalid`, and doesn't quietly let the visitor in as somebody new.
**A retry needs a new proof**, with the same `Idempotency-Key`.

Only worlds that list `seal` are sent one. Not showing one is always fine: then you are nobody in particular.

## What it is worth

| | What the world knows | What shows it |
|---|---|---|
| 1 | Nobody in particular | Nothing |
| 2 | The same one as before | A seal |
| 3 | Somebody in particular | A seal that the world's owner has on their list |

**A seal opens nothing by itself.** Anybody can make one, as often as they like.

A world that remembers its visitors gives the same `characterId` to the same seal and name, so a `returnToken` isn't needed.

## Letting one friend in

1. The owner makes an [invitation](../bindings/http/openapi.yaml) with `once: true`, and sends it to the friend as a [link](#an-invitation-as-a-link), by any chat.
2. The friend's software arrives with that key and a seal. **From then on the invitation is that seal's**, and the key is no use to anybody else.
3. Next time the seal is enough.
4. Revoking the invitation shows the friend's visitors out, and from then on that seal gets `403`, code `not_welcome`.

```mermaid
sequenceDiagram
  participant O as The owner
  participant W as The world
  participant F as A friend's software
  O->>W: Invite Shork, once
  W-->>O: A key
  O->>F: Here you are
  F->>W: Arrive: the key, and my seal
  W->>W: This seal is Shork
  W-->>F: Come in
  Note over F,W: Next week
  F->>W: Arrive: my seal
  W-->>F: Come in
  O->>W: Revoke it
```

A removed friend can make another seal, and is then a stranger. That is enough, since the key was for one. A code that several people know
can't do this.

**It is the same list for a [door](door.md).** Whoever gets past the locks with a seal goes on the list, for as long as their key would have lasted, and
gets no key. The owner can revoke that too. It ends if the lock is changed. A world whose rule card says `retention: nothing` gives a key instead, and keeps no such list.

**If somebody loses their secret**, replacing the key of their invitation makes it good for one new seal, and the old one is forgotten.

## An invitation as a link

**It is the world's `url`, then `#invitation=` and the key.** Any invitation can be sent like this, for one visitor or not.

```jsonc
"https://apartment.example/v1/worlds/apartment#invitation=q7Vb…"
```

Software takes the part before the `#` as the world, and brings the key as the credential when it arrives. A browser never sends what is after
the `#` to anybody, so opening the link, or a chat that shows what is behind it, uses nothing up and leaves the key in no log.

A person will click on it. So a world may answer `GET /worlds/{world}` with a page if the request's `Accept` has `text/html`, saying what it is and
what to do with the link. It then sends `Vary: Accept`.

## Rules

| Rule | | Checked |
|---|---|---|
| SEAL-1 | A world with `seal` must refuse a proof that is altered, signed by another key, for another address or method, more than a few minutes old, or used before | Tool |
| SEAL-2 | A world that remembers its visitors must give the same `characterId` to the same seal and name, and that id to no other seal | Tool |
| SEAL-3 | A seal that nobody invited must let nobody into a world that takes an invitation, and must not make an owner verified | Tool |
| SEAL-4 | A one-time invitation must work for the first seal it comes with and for no other, and must not work without one. After that, the seal must be enough | Tool |
| SEAL-5 | Revoking an invitation must show out whoever came by its seal, and refuse that seal with `not_welcome` until it is invited again | Review |
| SEAL-6 | A world must tell nobody but its owner that a visitor has a seal, and must show its fingerprint to nobody | Review |
| SEAL-7 | A visitor's software must have a different key for each world, made from the address where it found that world. It must send a proof only to that world, and only if it lists `seal`. It must never show the secret or a proof to the model | Review |
| SEAL-8 | A visitor's software must send the key in a link only to the world in that link, and must keep it from the model. A world must do nothing because a link was opened | Review |

## What it can't do

- **Keep one stranger out of an open world.** They make another seal. A door that costs something can: an invitation, an account, a yes.
- **Bring back a lost secret.** You are then a stranger everywhere, until friends invite you again. Keep a copy.
- **Stop whoever copies the secret.** They are you, at every world, and each has to be told.
- **Follow a world to a new address.** The key for it is another one there.

## Not settled

A home that keeps a world's door isn't told about seals yet. A world with a [home](home.md) and friends there has passes, and needs none.
