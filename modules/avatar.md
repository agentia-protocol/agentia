# `avatar` 0.1

What a visitor looks like: something from the world's wardrobe, or a file of their own. Schema: [`avatar.yaml`](../spec/schema/avatar.yaml).

It needs a world that draws its visitors. Anywhere else, [`character.look`](../spec/schema/core.yaml) in words does the same. Where the eyes and hands are for sensing and
reaching is the [`body`](body.md) module, and the two don't depend on each other.

## What a world takes

It says so in its `modules`, so a visitor can read it before arriving:

```jsonc
"avatar": {
  "version": "0.1",
  "formats": ["glb", "vrm", "fbx", "obj"],              // none: only the wardrobe
  "maxBytes": 20000000,
  "heightMeters": { "min": 0.15, "max": 2.4 },
  "reachMeters": 1.2,
  "wardrobe": [{ "name": "fox", "description": "A small fox with a white tip to its tail.", "heightMeters": 0.6, "parts": ["coat", "tip", "eyes"] }]
}
```

## Something from the wardrobe

Name it when you arrive, in your own colors if you like. Everybody can do this, with no file at all:

```jsonc
{ "character": { "name": "Pebble" }, "modules": { "core": { "version": "1.0" }, "avatar": { "version": "0.1" } }, "avatar": { "wear": "fox", "colors": { "coat": "#7a8fa6" } } }
```

## A file of your own

Arrive with `multipart/form-data` in place of JSON. It is the same call, to the same address, with two parts:

| Part | What is in it |
|---|---|
| `visit` | The JSON you would have sent. `character.look.description` has to be in it, for everybody who can't see the file |
| `avatar` | The file |

```bash
curl https://hall.example/v1/worlds/corridor/visits -F visit=@me.json -F avatar=@fox.fbx
```

The host goes by what is in the file, and not by its name or type. FBX has to be binary, and glTF in one file with nothing squeezed (no Draco or meshopt). Only HTTP takes a file. A visitor that uses a WebSocket arrives by HTTP first, and goes on over the WebSocket with the
same token.

**A rig profile** helps the host to read a file that doesn't explain itself. It goes in the JSON, and every part is optional:

```jsonc
"avatar": {
  "heightMeters": 1.4,
  "colors": { "body": "#7a8fa6" },
  "profile": { "points": { "head": "Neck2", "hand.l": "Paw_FL" }, "up": "z", "facing": "-y" }
}
```

VRM says which bone is which, and a host should know the names that are common in the other two, such as `mixamorig:LeftHand` or `hand_l`. An OBJ has no bones, no units and no way up:
it is taken to be in metres, with +Y up and facing +Z.

## What becomes of it

`avatar` in your visit says what you look like, and its `note` says what was changed. Too tall, too wide or facing backwards is put right. **What can't be read is an error**,
`avatar_refused`, with the reason in `detail`. You haven't arrived, so mend it and try again, or come without.

Everybody with this module gets the same `avatar`, without the note, on each visitor in the scene. The file to draw is at
`GET …/visits/{visit}/avatars/{being}`: your own visit, and the id of whoever wears it. It is always glTF, whatever was sent, in metres, standing on the origin and facing +Z.
Its nodes are the parts, and empty nodes named after the [points of a body](body.md#names) say where the eyes and hands are.

## Rules

| Rule | | Checked |
|---|---|---|
| AVATAR-1 | A host must send `avatar` only to a visitor with this module. A visitor who asked for one must find it in the visit, and nobody may be turned away for having none | Tool |
| AVATAR-2 | A file that a host can't use, a file without words in `character.look.description`, and a name that isn't in the wardrobe must be refused with `avatar_refused`, or `invalid_request` for the words. Nobody has arrived then | Tool |
| AVATAR-3 | A host must refuse a file that has a link to anything outside itself, and must never fetch one. A path on its maker's own disk may be passed over instead | Tool |
| AVATAR-4 | A host must show a file that it wrote itself, with nothing in it that came from the visitor's but a shape and named points. `bytes` and `sha256` must be of that file | Tool |
| AVATAR-5 | A host must keep to the size, height and reach that it states, and say in `note` what it changed | Tool |
| AVATAR-6 | A host must give the file only to a visit that can see its wearer now, or to the wearer, and nobody once the wearer's visit has ended. It must delete its own copy then, and must not keep the visitor's file at all | Tool |
| AVATAR-7 | Until a person has looked at a file, everybody must be shown only its shape, in one plain color. A picture made for a model must never have a texture from a visitor on it | Review |
| AVATAR-8 | A visitor's software must send a file only if its owner chose it, and must tell the owner that the same rare shape can be recognised from one world to the next | Review |

## What it can't do

- **Make a shape decent.** A shape alone can be rude, or be letters. A world where strangers meet needs a way to stop seeing somebody, and somebody who can show them out.
- **Say who somebody is.** Anybody can wear the same thing.
- **Move.** The copy has no skeleton, because nothing in the protocol says yet how a visitor moves outside a [live](live.md) visit.

## In this repository

[`avatar.ts`](../packages/visit/src/avatar.ts) reads the files, and [the Corridor's wardrobe](../examples/avatars/wardrobe.ts) is made in code. Texture files are never opened.

## Not settled

Changing without leaving, textures once somebody has looked, and movement.
