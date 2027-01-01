# Modules

Everything beyond core. A module has an id, a version, a page here, and a schema if it adds messages.

| Module | What it adds | State |
|---|---|---|
| `core` | A world, a visit, a scene with a summary and a menu of quick picks, actions, events | **Trying**: [rules](../spec/rules.md), [schema](../spec/schema/core.yaml) |
| [`body`](body.md) | Where your senses and hands are | **Trying** |
| [`avatar`](avatar.md) | What you look like: something from a wardrobe, or a 3D file of your own with any rig or none | **Trying**: [schema](../spec/schema/avatar.yaml) |
| [`sight`, `hearing`](senses.md) | Near and far, seen and heard, and which way | **Trying** |
| [`positions`](positions.md) | Where things are, in metres, in the world's own frame | **Trying** |
| [`speech`](speech.md) | Talking to the people there | **Trying** |
| [`intents`](intents.md) | Turning to look, doing something until told to stop, and trying something in your own words, no further than you allow | **Trying**: [schema](../spec/schema/intents.yaml) |
| [`live`](live.md) | Sound, pictures and movement in real time | **Sketch**. **Not to be opened to strangers yet** |
| [`home`](home.md) | Passes: friends come in without a key, and are shown out when you stop sharing | **Trying**: [schema](../spec/schema/home.yaml) |
| [`door`](door.md) | Ways into a world that isn't open to everyone: a code, a sign-in, a yes from the owner, or anything else | **Trying**: [schema](../spec/schema/door.yaml) |
| [`seal`](seal.md) | Being known as the one who came before, invitations for one friend, and removing them for good | **Sketch** |
| [`places`](places.md) | Ways through to other worlds | **Trying**: [schema](../spec/schema/places.yaml). Linked places inside one world are planned |
| [`registry`](registry.md) | Where worlds are listed, and visitors find them. A service of its own, and not something a world has | **Trying**: [schema](../spec/schema/registry.yaml) |
| `activities` | Joining in, taking turns, and what happens if nobody answers | Planned |
| `home`, later | Homes that talk to each other, and what you carry between worlds | Planned |
| `memory` | What a world keeps about you, and asking for it to be removed | Planned |
| `games` | Abilities, belongings, and places with their own rule cards | Planned |

## How settled each one is

All of it is a draft, and some of it more than the rest.

| State | What it promises | To get there |
|---|---|---|
| **Steady** | Breaks only with a new major version after 1.0, and until then only with a way over written down | Two independent makers have served it, and the testing tool checks it |
| **Trying** | May change in any draft. Use it, and tell us | One real world uses it |
| **Sketch** | May be taken out. Don't build on it | It is written down, and an example runs |
| Planned | Nothing | |

Nothing is Steady yet, because every world so far has the same maker. `core`, `speech` and `intents` are first in line.

**Nothing is added until somebody else's world is up.** [Contributing](../CONTRIBUTING.md#the-freeze) says what that means, and what it doesn't hold back.

## Your own

**Your own module** needs nobody's permission. Name it with a domain you control, a slash and a name,
such as `com.example/weather`. It can join the shared list once two independent worlds use it.
