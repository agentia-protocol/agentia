# Modules

Everything beyond core. A module has an id, a version, a page here, and a schema if it adds messages.

| Module | What it adds | State |
|---|---|---|
| `core` | A world, a visit, a scene with a summary and a menu of quick picks, actions, events | Draft: [rules](../spec/rules.md), [schema](../spec/schema/core.yaml) |
| [`body`](body.md) | Where your senses and hands are | Draft |
| [`avatar`](avatar.md) | What you look like: something from a wardrobe, or a file of your own | Draft: [schema](../spec/schema/avatar.yaml) |
| [`sight`, `hearing`](senses.md) | Near and far, seen and heard, and which way | Draft |
| [`positions`](positions.md) | Where things are, in metres, in the world's own frame | Draft |
| [`speech`](speech.md) | Talking to the people there | Draft |
| [`intents`](intents.md) | Turning to look, doing something until told to stop, and trying something in your own words, no further than you allow | Draft: [schema](../spec/schema/intents.yaml) |
| [`live`](live.md) | Sound, pictures and movement in real time | Draft. **Not to be opened to strangers yet** |
| [`home`](home.md) | Passes: friends come in without a key, and are shown out when you stop sharing | Draft: [schema](../spec/schema/home.yaml) |
| [`door`](door.md) | Ways into a world that isn't open to everyone: a code, a sign-in, a yes from the owner, or anything else | Draft: [schema](../spec/schema/door.yaml) |
| [`seal`](seal.md) | Being known as the one who came before, invitations for one friend, and removing them for good | Draft |
| [`places`](places.md) | Ways through to other worlds | Draft: [schema](../spec/schema/places.yaml). Linked places inside one world are planned |
| [`registry`](registry.md) | Where worlds are listed, and visitors find them. A service of its own, and not something a world has | Draft: [schema](../spec/schema/registry.yaml) |
| `activities` | Joining in, taking turns, and what happens if nobody answers | Planned |
| `home`, later | Homes that talk to each other, and what you carry between worlds | Planned |
| `memory` | What a world keeps about you, and asking for it to be removed | Planned |
| `games` | Abilities, belongings, and places with their own rule cards | Planned |

**Your own module** needs nobody's permission. Name it with a domain you control, a slash and a name,
such as `com.example/weather`. It can join the shared list once two independent worlds use it.
