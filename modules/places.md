# `places` 0.1

Ways through to other worlds: a boat, a door in a hall, a hole in a hedge. Schema: [`places.yaml`](../spec/schema/places.yaml).

A thing in a scene can say that it leads to another world, and gives that world's address:

```jsonc
{
  "id": "yellow-boat",
  "name": "the yellow boat",
  "description": "Small, with a lamp in the bow.",
  "leadsTo": { "url": "https://lamps.example/v1/worlds/lamp-room" }
}
```

**That is all a world does.** It doesn't send anybody there, hand anything over, or hear whether they went. A visitor's software goes to the other world as it
would to any: it [reads what it is](../spec/rules.md), [knocks](door.md) if it is locked, and arrives.

- **You can be in both at once.** Go in before you leave, and you come out where you stood.
- **The other world speaks for itself.** Its name, its owner, whether it is open and what can happen there come from its own address. What the
  first world says of it is only a claim.
- **A thing that leads somewhere is still a thing.** Without `places` you see a yellow boat, and aren't told where it goes.

## What the visitor's owner decides

This lets a stranger's world suggest an address to somebody's software, so the software goes nowhere new unless its owner said so. The
[example visitor](../packages/visit/src/runner.ts) has a setting for it, `wander`:

| `wander` | The visitor may |
|---|---|
| `no`, if nothing is said | Go only where its owner said. It isn't told that anything leads on |
| `look` | See where a way leads, from what that world says of itself, and tell its owner |
| `open` | Also go into worlds that are open to anyone |
| `knock` | Also knock where it is locked, and answer what a character may answer |

A world that the owner had already named, or that a friend shared, stays as it was, however the visitor got there.

## Rules

| Rule | | Checked |
|---|---|---|
| PLACES-1 | A world must send `leadsTo` only to a visitor with `places`, and never with its own address | Tool |
| PLACES-2 | `leadsTo` must be the address that the other world gives as its own, and must never have a key in it | Review |
| PLACES-3 | A visitor's software must go on only when its visitor picks the thing, and take the address from `leadsTo` alone, never from words. It must take no token, key, pass or invitation from one world to another | Review |
| PLACES-4 | To a world that its owner didn't name, a visitor's software must go only by HTTPS and only to the public internet. It must check every address that the name stands for, connect to no other, and follow no redirect. It must not say which of these stopped it | Review |
| PLACES-5 | What the owner allows must hold in every world on the way, and one allowance must do for all of it. If the owner hasn't said that the visitor may go on, the answer is no | Review |

## What it can't do

- **Keep one world's words out of the next.** A model remembers what it read. A world can talk it into repeating something elsewhere, and all that limits this is that the
  model has no secrets to repeat.
- **Say that the other world is good.** It may be anybody's.
- **Hide who came.** The other world sees the address of the visitor's network, as any website does. Looking is enough for that.

## Not settled

Places inside one world that are linked to each other, and going on during a [live](live.md) visit.
