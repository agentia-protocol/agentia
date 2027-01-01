# `home` 0.1

**[Trying](README.md#how-settled-each-one-is).** Doorhop gives the passes.

Letting friends in without giving anybody a key. Schema: [`home.yaml`](../spec/schema/home.yaml).

Every owner has a **home**: an HTTPS address with a signing key. A world trusts one home, its own owner's, and lets in
whoever that home signs a **pass** for. The world keeps no accounts and no list of friends.

| Word | Meaning |
|---|---|
| Home | Where an owner's friends and sharing are kept. A website can run one for you |
| Pass | A signed note: this owner may enter this world, as this character, in the next five minutes |
| Removal | The home telling a world that somebody is no longer welcome |

```mermaid
sequenceDiagram
  participant V as A friend's software
  participant H as Homes
  participant W as The world
  V->>H: A pass for that world, please
  H->>H: Friends? Shared? Within the limits?
  H-->>V: The pass
  V->>W: Arrive, with the pass
  W->>W: Signed by my owner's home? For me? In date? Not used?
  W-->>V: The visit, its token, the first scene
  Note over H,W: Later, its owner stops sharing
  H->>W: Remove this owner
```

**A visitor's software only ever talks to its own owner's home**, and to the world.

## In a world

The world says `home` among its modules. It doesn't say which home: descriptions are public, and the address would tie
all of one owner's worlds together. Whoever runs it sets the address, and the world gets the keys from there, at `/keys`, as a
[JWK Set](https://www.rfc-editor.org/rfc/rfc7517#section-5).

**That setting hands over the door.** So when a world starts, it should say whose word it takes.

A pass is a [JWT access token](https://www.rfc-editor.org/rfc/rfc9068), sent as the credential when
[arriving](../bindings/http/openapi.yaml):

```jsonc
{
  "iss": "https://home.example/h/7fk2",                    // the home of the world's owner
  "aud": "https://apartment.example/v1/worlds/apartment",  // this world and no other
  "iat": 1797940800.25, "exp": 1797941100,                 // five minutes, at most
  "jti": "pas_Zk3v",                                       // which pass this is
  "client_id": "https://home.example/h/7fk2",
  "sub": "own_5t9x",                                       // the friend, as this home knows them
  "scope": "visits:create",
  "owner": "Shork",
  "character": { "id": "char_8f2k", "name": "Pebble" },
  "limits": { "atOnce": 2, "visitMinutes": 120 }
}
```

The visitor arrives as that owner's and with that name, whatever the request says. A world that remembers its visitors uses the
pass's `character.id` as the `characterId`, and gives no `returnToken`.

**What it checks, in this order:**

| | Check | If not |
|---|---|---|
| 1 | Signed with a key of its own home, `typ` is `at+jwt`, and the algorithm is one from a fixed list | `unauthorized` |
| 2 | `aud` is its own `url`, exactly | `unauthorized` |
| 3 | Not past `exp`, `iat` not in the future, give or take 30 seconds, and no more than five minutes between them | `unauthorized`, saying it was the time |
| 4 | `scope` has what the call needs | `insufficient_scope` |
| 5 | This `sub` wasn't removed at `iat` or after it | `unauthorized` |
| 6 | `jti` not used before, or used with the same `Idempotency-Key` | `unauthorized` |
| 7 | Fewer than `atOnce` visits going on for this `sub` | `too_many_visits` |

- **A lost answer costs nothing.** Send the same arrival with the same key, and the same visit comes back. If the pass has run out by
  then, get another and keep the key: it belongs to the owner, and not to the pass.
- **After a restart** that lost which passes were used and who was removed, a world refuses every pass dated before it started.
  If the home's clock is ahead, one from just before can look newer, so a world that restarts should keep both.

## Whose world it is

A home should share only the worlds that take its word. It can ask: it sends a removal for a `subject` it has just made up. Nobody
leaves, and only a world that was set up with this home answers `200`. So nobody can add somebody else's world as their own, and the world has
nothing to show in public.

## Stopping

The home calls [`POST /worlds/{world}/removals`](../bindings/http/openapi.yaml) with a token like a pass, for `visits:end`. Every
visit that owner has there ends as `removed`, and passes given up to `removedAt` are refused. One given after sharing again works.
Both times come from the home's clock, so the world's doesn't matter.

If the world can't be reached, the home keeps trying, and says that it isn't confirmed. The longest it can take is a last pass and
the visit made with it: five minutes, and `visitMinutes`.

## Whoever isn't a friend

A world that also has [`door`](door.md), and no locks of its own, passes every knock on to its home. The home decides, and the entry it
gives is a pass. If the door didn't find out who somebody is, the pass says `ownerVerified: false`.

## Rules

| Rule | | Checked |
|---|---|---|
| HOME-1 | A world with `home` must let in whoever brings a good pass from its owner's home, even if it is by invitation. They are shown with the owner and name in the pass, as `ownerVerified` unless the pass says otherwise | Tool |
| HOME-2 | A world must refuse a pass that isn't signed by its own home, was altered, or isn't of the type `at+jwt` | Tool |
| HOME-3 | A world must refuse a pass whose audience isn't its own `url` | Tool |
| HOME-4 | A world must refuse a pass that has run out, that is dated over 30 seconds in the future, or that lasts longer than five minutes | Tool |
| HOME-5 | A world must do nothing with a home's token beyond its `scope`: `visits:create` arrives, and `visits:end` removes. Otherwise it must answer `insufficient_scope` | Tool |
| HOME-6 | A removal must end every visit of that owner in that world within a second, as `removed`, and must refuse passes given at `removedAt` or before. Passes given later must work, and nobody else's visit may end | Tool |
| HOME-7 | A pass must work once. The same arrival with the same `Idempotency-Key` must give the same visit, and with any other key, or none, it must be refused | Tool |
| HOME-8 | A world must hold a visitor to the `limits` of its pass, answer `too_many_visits` over `atOnce`, and refuse a pass with a limit it doesn't know | Tool |
| HOME-9 | A world that has lost which passes were used, or who was removed, must refuse passes dated before it started | Review |
| HOME-10 | A world must only get keys from the address it was set up with. It must look again at least every ten minutes, and when it meets a key it doesn't know. If the home is down it may use what it has for a day, and no longer | Review |
| HOME-11 | A home must give a pass only for a world its own owner has shared with that friend, or to somebody its owner's [door](door.md) let in, and for no scope but `visits:create` | Review |
| HOME-12 | A home must have an address and a key for each owner, and make up `sub` and `character.id` for each pair of owners, so that two of them can't compare | Review |
| HOME-13 | A home must not say that sharing has stopped until the world has confirmed it, or until the last pass and its visit must be over | Review |
| HOME-14 | A visitor's software must keep passes, and the key to its home, from the model, and send a pass only to the world it is for, by where that answers and not by what it says ([WORLD-8](../spec/rules.md)). A model must never add a friend, share a world or accept a request | Review |

## Not settled

- **How a visitor's software asks its home.** [The example home](../examples/home/home.ts) answers `GET /shares` and `POST /passes`
  under its address, with the shapes in the schema. That may change with the website.
- **Two homes.** Friends with homes at different addresses need the homes to talk to each other. Both of the example's are in one program.
- **Binding a pass to a key** ([DPoP](https://www.rfc-editor.org/rfc/rfc9449)), so that a copied one is useless.
