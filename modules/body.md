# `body` 0.1

**[Trying](README.md#how-settled-each-one-is).** The Claudeons apartment has it.

Where a visitor's senses and hands are. Schema: [`body.yaml`](../spec/schema/body.yaml).

A body is named points, called **anchors**, with **senses** and **effectors** on them. It needs no
skeleton, so it fits a person, a raccoon, a robot arm or a cloud with one eye. Every part is optional.

**The frame:** metres, right-handed, +Y up, facing +Z, with the origin on the floor under the body. So the body's
**left is +X**, and `hand.r` has a negative x.
An anchor's `position` is measured from its `parent`, or from `root` if it has none.

## Names

| Anchor | What it is | Lines up with |
|---|---|---|
| `root` | The floor under the body | OpenXR's local floor |
| `hips`, `head`, `hand.l`, `hand.r`, `foot.l`, `foot.r` | Body points | VRM 1.0 bones |
| `eye.l`, `eye.r`, `eye.c` | Eyes, or the point between them | VRM look-at; OpenXR views |
| `ear.l`, `ear.r`, `ear.1` and up | Ears, as many as there are | Defined here |
| `mouth` | Where speech comes from | Defined here |
| Anything else | `tail`, `leg.fl` | Yours |

## What it means in each kind of world

| Part | 3D or XR | 2D | Text | Chat room |
|---|---|---|---|---|
| Eye height | Where the camera sits | Ignored, or sprite size | "You can see under the table" | Nothing |
| Field of view | The camera's | The viewport | What is in view or behind you | Nothing |
| Two ears | A binaural mix | Left and right | Which way a sound came from | One voice channel |
| Hands | What you can reach | What you can use nearby | How many things you can carry | Nothing |
| Mouth | Where your voice comes from | Your speech bubble | Speech | A message or voice |

The host answers with `bodyFit`, so that nothing a visitor sent is dropped in silence.

## Rules

| Rule | | Checked |
|---|---|---|
| BODY-1 | A visitor that sent a body must get a `bodyFit` that covers `heightMeters`, every anchor and every effector, by name. `+` joins parts that go together, as in `eye.l+eye.r`. An effector on an anchor is covered by the anchor's line | Tool |
| BODY-2 | A host must accept a different body, or none, on every visit | Tool |
| BODY-3 | A body whose anchors hang from one that isn't there, or go round in a circle, must be refused with `invalid_request` | Tool |
| BODY-4 | A host must work out what a visitor senses itself. A 360° field of view is a request, and never shows what the world's own walls would hide. It also decides size itself, and says what the visitor got | Review |

**A body isn't a look.** Ears, tails and the like are drawn from `character.look`. A host that ignores the anchor for one
should say so in its line.
