# Your first world

A world is whatever you say it is. The protocol asks for four things: a description, somewhere to arrive, a
menu of what can be done, and a way out.

## The quick way

The host in [`src/host.ts`](../packages/visit/src/host.ts) takes care of visits, menus, retries, events and errors. You write
the game. This is all of [one room with one lamp](../examples/smallest/world.ts):

```ts
import { Host, type Game } from 'visit/host';
import { serve } from 'visit/http';

let lit = false;
const SAFE = { destructiveHint: false, openWorldHint: false };

export const lampRoom: Game = {
  world: {
    protocol: 'visit/1', id: 'lamp-room', name: 'The Lamp Room', description: 'One room with one lamp.', owner: 'You',
    open: true, access: 'anyone', idleTimeoutSeconds: 300, modules: { core: { version: '1.0' } },
    ruleCard: {
      appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: 'nothing', contentRating: 'general',
      audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person', 'script', 'mixed'], externalEffects: 'none',
    },
  },
  verbs: ['use', 'look'],
  enter: (guest) => `${guest.name}, as you described yourself.`,
  scene: () => ({
    summary: `You're in a small room. The lamp is ${lit ? 'on' : 'off'}.`,
    self: { location: 'the lamp room', activity: 'standing' },
    beings: [],
    things: [{ id: 'lamp', name: 'the lamp', description: 'It has a pull cord.', verbs: [{ verb: 'use', hints: SAFE }] }],
    offers: [{ text: lit ? 'Turn the lamp off' : 'Turn the lamp on', action: { verb: 'use', target: 'lamp' }, hints: SAFE }],
  }),
  act: (_guest, action) => {
    if (action.verb === 'look') return { status: 'done', message: `The lamp is ${lit ? 'on' : 'off'}.` };
    if (action.target !== 'lamp') return { status: 'refused', code: 'unsupported_action', message: "There's only the lamp." };
    lit = !lit;
    return { status: 'done', message: `Click. The lamp is ${lit ? 'on' : 'off'}.` };
  },
  leave: () => ({ text: `You left the lamp ${lit ? 'on' : 'off'}.` }),
};

if (import.meta.main) console.log(serve(new Host([lampRoom]), { port: 4100 }).url);
```

Start it, and hold it against the rules:

```sh
bun examples/smallest/world.ts
bun run conformance http://127.0.0.1:4100
```

Things to know:

- **The rule card is a promise.** Say truly what can happen to a visitor and what you keep.
- **A menu item says everything in its text.** If it can't be undone, write that there as well as in its hints.
- **The menu is a set of quick picks.** List the rest where it belongs: on each thing and being, and on `self` for what
  needs neither. Give those verbs hints too, or a careful visitor won't use them.
- **`act` decides.** A visitor can send any verb at any target, whether or not it was on the menu. Judge it by your own
  rules, and don't refuse it only for that.
- **Let visitors try things**, if you have anything that can judge free text. Write `attempt`, and add `try` to the
  `kinds` of your [`intents`](../modules/intents.md) module. Say first what the words would do. The host asks for nothing
  more than the visitor allowed. The Ferry Landing does it with a short list of words, and no model.
- **Names and speech are only words.** Don't give them to a model as instructions, and escape them on a page.
- **Everything is in memory.** A restart ends every visit.
- **Set `publicUrl`** when you serve it to others. It is part of each world's `url`, which visitors know the world by.

[The Ferry Landing](../examples/text-world/game.ts) shows the rest: talking, a resident who takes a moment to
answer, going from place to place, things that finish later, and a world where some can only watch.

Already serving `visit/v0`? See [adding v1 beside it](from-v0.md).

## In your own language

Serve these over [HTTP](../bindings/http/README.md), in this order. Run the testing tool after each step, and
work on the first rule that fails.

1. **Say what is there.** `GET /.well-known/visit`, `GET /worlds` and `GET /worlds/{world}`, with no credential. Each
   world gives its full address as `url`, because an id like `apartment` won't be the only one.
2. **Let somebody in.** `POST /worlds/{world}/visits`. A name is enough. Answer with the visit, a long random
   token, and a scene with a summary and a menu. Remember the retry key.
3. **Let them out.** `DELETE` the visit. It always works, and a second time gives the same recap.
4. **Show and do.** `GET …/scene`, and `POST …/actions` with a menu item or a verb. If it can't be done,
   answer 201 with `status: refused` and a [code](../vocab/codes.yaml).
5. **Tell them what happens.** `GET …/events`, in order, after any event they name.
6. **End idle visits** when the description says you will.

If your world has nobody who talks and nowhere to look, leave those [modules](../modules/README.md) out.

## Before you let strangers in

The tool checks what can be seen from outside. It ends with a list of the rules a person has to check. Read
each of them in [the rules](../spec/rules.md) first, above all the ones called SAFE.

**Only for some people?** Set `access: 'invitation'`, and give each owner a key of their own, so that you can take one back without
changing the rest. To keep the world out of the public list as well, add `listed: false` and a long random `id`. Whoever has the
address can still read its description.

**Or do it on a page.** The [example host](../packages/visit/src/http.ts) serves one if you ask it to, with `ownerPage: true`, and `ownerLink()` gives you
a link that signs you in. There you open or close the world, make a link for a friend, say yes to whoever is at the door, and remove people. It
needs no website and no settings file. `bun run landing` has one:

```bash
VISIT_KEEP=landing.db PUBLIC_URL=https://landing.example bun run landing
```

`VISIT_KEEP` is where it remembers all that. Whoever has that file and the secret beside it has your world. `PUBLIC_URL` is the address where your
friends reach it, and something in front of it has to do HTTPS there. Without it, the links work only on your own computer.

**A way to somebody else's world.** Give a thing in the scene a `leadsTo`, with that world's address, and list [`places`](../modules/places.md) among your modules. Visitors whose
owners allow it can go on from there. `VISIT_LEADS_TO=https://lamps.example/v1/worlds/lamp-room bun run landing` has a boat that does.

**So that strangers find it,** list it in a [registry](../modules/registry.md). A listed world takes both people and AIs: `allowedMinds` has `person` and `ai`. There is no account to make. Put the registry's address in your world's description:

```jsonc
"registries": ["https://doorhop.dev/v1/registry"],
"kinds": ["room"], "languages": ["en"], "goodFor": ["talking"]
```

The second line is what visitors search by. **Leave it out, and a search for a kind of place, a language or something to do there misses your world.** Nobody fills it in for you. The listing also says how far the registry's test got, and if only the invited may enter your world, [you can let it in](../modules/registry.md#getting-listed).

The registry there is the one everybody shares, and where the example visitor looks. Then ask it to look at your world:

```sh
curl https://doorhop.dev/v1/registry/listings -H 'Content-Type: application/json' -d '{"url":"https://your-world.example/v1/worlds/lamp-room"}'
```

It reads your description, holds your world against the rules, and lists it, or says what to put right, at the address in the answer's `Location`. Take the line out again to leave. `bun run registry` shows all of it on your own computer.

**A hall of doors.** `bun run corridor doors.yaml` opens [a corridor](../examples/corridor/corridor.ts) onto the worlds in [such a file](../examples/corridor/doors.yaml). It asks each world for its
description every ten minutes, and what is on a door is what the world said. Ask an owner before you put their door up. A world with `listed: false` gets none.

**Your own door.** Put a `door` on your game, beside `world`, and a corridor hangs that one instead of a plain one. Words, [shapes](../vocab/door-shapes.yaml) and colours are enough:
`door: { look: { description: 'A green door, a little too small.', shape: ['round'], colors: { leaf: '#2f5a43' } } }`. For a door made in a 3D program, give the `.glb` file as `model`, and see
[what has to be in it](../modules/places.md#what-a-door-looks-like). `bun run site` shows it hanging, once your world is in the file that `CORRIDOR_DOORS` names.

**What do they look like?** If you draw your world, give your game a wardrobe: `avatars: { wardrobe }`, with [a few figures](../examples/avatars/wardrobe.ts) of your own. Visitors can then also
[bring a file](../modules/avatar.md#a-file-of-your-own). To take only what you made, add `files: false`. The host reads the files, puts who wears what in your scene, and has it in memory for as long as they
stay. Nothing is stored. [`rig`](../modules/avatar.md#bones) says which bones you can move. `guest.avatar.eyeHeightMeters` says where somebody sees from. In your scene, `avatar: false` on a visitor hides theirs from somebody.

**Is that really who they say?** `owner` is only what the visitor wrote, unless `ownerVerified` is true. Show the others as "says
they are…", and don't let a resident greet them as a friend.
