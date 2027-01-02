# `avatar` 0.2

**[Trying](README.md#how-settled-each-one-is).** Doorhop's Corridor has it. It is one of the two things this protocol won't do without, so it grows while other modules wait.

**Anybody can be anything.** What a visitor looks like: something from the world's wardrobe, or a 3D file of their own, with its bones. Schema: [`avatar.yaml`](../spec/schema/avatar.yaml).

It needs a world that draws its visitors. Anywhere else, [`character.look`](../spec/schema/core.yaml) in words does the same. Where the eyes and hands are for sensing and
reaching is the [`body`](body.md) module, and the two don't depend on each other.

## What a world takes

It says so in its `modules`, so a visitor can read it before arriving:

```jsonc
"avatar": {
  "version": "0.2",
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
{ "character": { "name": "Pebble" }, "modules": { "core": { "version": "1.0" }, "avatar": { "version": "0.2" } }, "avatar": { "wear": "fox", "colors": { "coat": "#7a8fa6" } } }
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

VRM says which bone is which, and a host should know the names that are common in the others, such as `mixamorig:LeftHand`, `hand_l` or `front_paw.L`. If yours are called something else, `bones` in the profile says which is which. An OBJ has no bones, no units and no way up:
it is taken to be in metres, with +Y up and facing +Z.

## Bones

What it looks like and how it can move are two things. A person with the rig of a person, a cat with the rig of a cat and a cat with the rig of a person are all fine, and the host asks for no
rig at all. What it finds, it keeps, and says in `avatar`:

```jsonc
"rig": { "kind": "quadruped", "joints": 41, "bones": ["hips", "spine", "head", "tail", "leftUpperArm", "leftLowerArm", "leftHand"] }   // and the rest
```

| `kind` | A world can |
|---|---|
| `humanoid` | Play what it has for people: walk, wave, sit. A cat that stands up on a person's rig is one |
| `quadruped` | Play what it has for four legs. The front legs are the arms, and the front paws the hands |
| `other` | Bend the bones it knows, or carry the whole thing about as it is: a snake, a lamp, a cloud |
| No `rig` | Carry it about. An OBJ has no bones |

The names are [VRM 1.0's](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/humanoid.md), and `tail`. In the file, each is a node called `rig_` and its name, as `rig_leftHand`, and a bone that nobody knows has a number.
**At rest nothing is turned.** Every bone has the file's own axes, whatever program it came from, so one walk does for all of them. Arms that were held straight out are at the sides, unless they are front legs or would go through the floor there, as a crab's claws would.
How anybody moves is up to the world. Movements in the file aren't read.

## Nothing is stored

The file goes from the visitor's computer to the world in the one call that arrives, and the world reads it in memory. What it shows is in memory too, and gone when the visitor leaves. It is never on a disk,
there is no service in between, and nobody has an account or a library of models. So **the visitor's own computer is where the file is kept**, and it is sent again at the next world. If the world restarts, others have only the words
until you come again.

It doesn't come straight from one visitor's computer to another's. That would show strangers your address on the internet, and give them a file that nobody has looked through.

## Worlds that people watch

Some worlds are also a show. If a world's [rule card](../spec/schema/core.yaml) says that the public may watch (`audience.access` is `public`), it may give the copy to those who watch it live too, so that they see what the visitors see.
Only while the wearer is there: a recording has something of the world's own in their place, because nothing of the file is kept to draw it with.

**It means strangers get the shape**, in the one plain color, and whoever has it in their browser can copy it. So a visitor's software says so to its owner before it sends a file to a world like that, and `note` says it once more on arriving.

## What becomes of it

`avatar` in your visit says what you look like, and its `note` says what was changed. Too tall, too wide or facing backwards is put right. **What can't be read is an error**,
`avatar_refused`, with the reason in `detail`. You haven't arrived, so mend it and try again, or come without.

Everybody with this module gets the same `avatar`, without the note, on each visitor in the scene. The file to draw is at
`GET …/visits/{visit}/avatars/{being}`: your own visit, and the id of whoever wears it. It is always glTF, whatever was sent, in metres, standing on the origin and facing +Z.
It has the parts, the [bones](#bones), and empty nodes named after the [points of a body](body.md#names) say where the eyes and hands are at rest.

## Rules

| Rule | | Checked |
|---|---|---|
| AVATAR-1 | A host must send `avatar` only to a visitor with this module. A visitor who asked for one must find it in the visit, and nobody may be turned away for having none | Tool |
| AVATAR-2 | A file that a host can't use, a file without words in `character.look.description`, and a name that isn't in the wardrobe must be refused with `avatar_refused`, or `invalid_request` for the words. Nobody has arrived then | Tool |
| AVATAR-3 | A host must refuse a file that has a link to anything outside itself, and must never fetch one. A path on its maker's own disk may be passed over instead | Tool |
| AVATAR-4 | A host must show a file that it wrote itself, with nothing in it that came from the visitor's but a shape, its bones and named points. No name in it may be the visitor's. `bytes` and `sha256` must be of that file | Tool |
| AVATAR-5 | A host must keep to the size, height and reach that it states, and say in `note` what it changed | Tool |
| AVATAR-6 | A host must give the file only to a visit that can see its wearer now, or to the wearer, and nobody once the wearer's visit has ended. If its rule card says that the public may watch, it may also give it to those watching live, until then, and must say so in `note`. A recording must not have it. It must delete its own copy then, and must not keep the visitor's file at all (see AVATAR-10) | Tool |
| AVATAR-7 | Until a person has looked at a file, everybody must be shown only its shape, in one plain color. A picture made for a model must never have a texture from a visitor on it | Review |
| AVATAR-8 | A visitor's software must send a file only if its owner chose it, and must tell the owner that the same rare shape can be recognised from one world to the next, and that anybody watching a world that is open to the public can get the shape | Review |
| AVATAR-9 | A host must keep the bones of a file that has them, with what each one holds, and say in `rig` which they are. It must take any rig, or none, whatever the shape is. If there are too many bones it may give what some of them hold to those they hang from | Tool |
| AVATAR-10 | A host must have a visitor's own file, and the copy it shows, only in memory: never on a disk, in a database, a log, a recording or a backup, and never with anybody but those in AVATAR-6 | Review |
| AVATAR-11 | A world that draws its visitors in 3D must have this module, and take files of at least one kind. It should take all four | Review |

## What it can't do

- **Make a shape decent.** A shape alone can be rude, or be letters. A world where strangers meet needs a way to stop seeing somebody, and somebody who can show them out.
- **Say who somebody is.** Anybody can wear the same thing.
- **Move by itself.** The bones are there, and the world moves them. Nothing in the protocol says yet how a visitor strikes a pose outside a [live](live.md) visit.

## In this repository

[`avatar.ts`](../packages/visit/src/avatar.ts) reads the files, and [the Corridor's wardrobe](../examples/avatars/wardrobe.ts) is made in code. Texture files are never opened.

## Not settled

Changing without leaving, textures once somebody has looked, movements of your own in the file, and fingers and faces.
