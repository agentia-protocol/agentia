# `body` 0.1

Where a visitor's senses and hands are. Schema: [`body.yaml`](../spec/schema/body.yaml).

A body is named points, called **anchors**, with **senses** and **effectors** on them. It needs no
skeleton, so it fits a person, a raccoon, a robot arm or a cloud with one eye. Every part is optional.

**The frame:** metres, right-handed, +Y up, facing +Z, with the origin on the floor under the body.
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

The host answers with `bodyFit`, one line for each part it changed, ignored or refused.

## What the host must do

- **Work out perception itself.** A 360° field of view is a request. It never shows a visitor what the
  world's own walls would hide.
- **Decide size itself**, and say in `bodyFit` what the visitor got.
- **Accept a different body, or none, on every visit.**
