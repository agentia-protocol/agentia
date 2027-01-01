# `places` 0.1

**[Trying](README.md#how-settled-each-one-is).** Doorhop's Corridor has it.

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

The same setting holds for worlds that it finds in [a registry](registry.md).

A world that the owner had already named, or that a friend shared, stays as it was, however the visitor got there.

## Rules

| Rule | | Checked |
|---|---|---|
| PLACES-1 | A world must send `leadsTo` only to a visitor with `places`, and never with its own address | Tool |
| PLACES-2 | `leadsTo` must be the address that the other world gives as its own, and must never have a key in it | Review |
| PLACES-3 | A visitor's software must go on only when its visitor picks the thing, and take the address from `leadsTo` alone, never from words. It must take no token, key, pass or invitation from one world to another | Review |
| PLACES-4 | To a world that its owner didn't name, a visitor's software must go only by HTTPS and only to the public internet. It must check every address that the name stands for, connect to no other, and follow no redirect. It must not say which of these stopped it | Review |
| PLACES-5 | What the owner allows must hold in every world on the way, and one allowance must do for all of it. If the owner hasn't said that the visitor may go on, the answer is no | Review |
| PLACES-6 | Whoever draws a way to another world must write that world's name, its host, and whether it is open, locked or closed, themselves, where nothing that the world sent can cover or change it. They must fetch a door's `model` themselves, and never have their visitors fetch it. Until a person has looked at the file, they must show only its shape, in plain colors | Review |

## What a door looks like

A world can say how its own door looks from outside, in `GET …/door`. Whoever has a way to that world can then draw it:

```jsonc
{
  "locked": false,
  "ways": [],
  "look": {
    "description": "A round door of tarred planks, with a brass porthole and a rope for a handle.",
    "shape": ["porthole", "round"],
    "colors": { "leaf": "#3b2a1e", "frame": "#8a6d3b", "light": "#ffcf7a" }
  },
  "model": { "url": "https://landing.example/v1/worlds/landing/door/model.glb", "mediaType": "model/gltf-binary", "bytes": 41260, "sha256": "9f2c…" }
}
```

All of it is optional. With nothing, it is a plain door with a name on it. [The shapes that others know](../vocab/door-shapes.yaml) are a short list, and a word of your own does no harm.

**A model** is a glTF 2.0 file, `.glb`, with everything in it. Metres, +Y up, facing +Z, with the origin on the floor in the middle of the doorway. It has to fit in a bay 3 m wide,
3 m high and 1 m deep, half of it in front of the origin. Whoever draws it uses the names of its nodes, and every one is optional:

| Node | What it is |
|---|---|
| `leaf`, or `leaf.l` and `leaf.r` | What opens. It swings on its outer edge: `leaf` and `leaf.l` on the side of −X |
| `handle`, `knocker`, `light`, `window` | Those. Inside a leaf, they move with it |
| `sign` | A point where there is room for the name, 1.2 m wide. Whoever draws it writes the name |
| `threshold` | A point that belongs on the floor in the middle, if that isn't the origin |
| Anything else | The frame |

A file with a link to anything outside itself, or one that needs an extension, is no use to anybody who takes care. Neither is one that sticks out of its bay.

## What it can't do

- **Keep one world's words out of the next.** A model remembers what it read. A world can talk it into repeating something elsewhere, and all that limits this is that the
  model has no secrets to repeat.
- **Say that the other world is good.** It may be anybody's.
- **Hide who came.** The other world sees the address of the visitor's network, as any website does. Looking is enough for that.

## Not settled

Places inside one world that are linked to each other, and going on during a [live](live.md) visit.
