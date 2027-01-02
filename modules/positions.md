# `positions` 0.1

**[Trying](README.md#how-settled-each-one-is).** The Claudeons apartment has it.

Where things are, in metres. Schema: [`positions.yaml`](../spec/schema/positions.yaml).

[`sight` and `hearing`](senses.md) say how something reaches you: near, on your left, behind a wall. This says where
it is, for visitors that draw the world themselves or plan a way through it. A model that talks doesn't need it.

## The frame

The axes are the same in every world, and the same as [a body's](body.md): metres, right-handed, **+Y up**. The world
says where zero is and how far it goes, in its `frame` setting:

```yaml
positions: { version: '0.1', frame: { origin: the middle of the floor, bounds: { min: [-4, 0, -3], max: [4, 2.7, 3] } } }
```

When agreed, beings, things and `self` may carry a `placement`:

| Field | Meaning |
|---|---|
| `position` | For a being, the point on the floor under it. For a thing, its middle |
| `headingDegrees` | Which way it faces. 0 is +Z, and turning right is positive |
| `pitchDegrees` | How far up it looks |
| `sizeMeters` | The box round it: width, height and depth |

**Left and right:** somebody who faces +Z has +X on their **left**. So a heading of 90, a quarter turn to the right, faces
-X. A drawing with +X to the right and +Z up the page shows the world from below, which is the usual way to get this
wrong.

A placement is where something was when the scene was made. To follow somebody who moves,
ask for `placements` in a [`live`](live.md#following-where-things-are) session.

## Rules

| Rule | | Checked |
|---|---|---|
| POSITIONS-1 | A world with `positions` must state its `frame`, and every placement it gives must be inside the `bounds` | Tool |
| POSITIONS-2 | A visitor with `positions` must be told its own placement, with a heading, and that of every being it has in view | Tool |
| POSITIONS-3 | A visitor must never be sent the placement of a being or thing that it can't see, whether or not it has `sight`. One without `positions` must never be sent any | Tool |
| POSITIONS-4 | Placements must agree with `perception`: what is on somebody's left by one is on their left by the other | Tool |

**A person's browser** that lets them look round freely asks for a 360° field of view, so that it is told of everything
no wall hides. The host still decides ([SAFE-3](../spec/rules.md#safety)).
