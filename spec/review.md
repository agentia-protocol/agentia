# Why a person has to look

Every rule that is marked **Review** in [the rules](rules.md), [Production](production.md) and [the modules](../modules/README.md), and why the
[testing tool](../packages/conformance/README.md) doesn't check it. A pass never covers these. Whoever wants to rely on a host or a visitor has to read its code, or ask whoever wrote it.

`bun run check` fails if a rule is missing here, or is here and no longer marked Review.

## It is about a visitor's software

The tool is a visitor. It sees worlds, and nobody's visitor comes to it. A checker for visitors would be a world that lays traps, and watches what comes.
The [hostile set](../packages/conformance/hostile/README.md) is the beginning of one. The example visitor is held to these by its own tests.

| Rule | What one would look for |
|---|---|
| WORLD-8 | It stays out of a world that gives another address as its own |
| KNOCK-6 | It knocks once, waits as long as it was told, and not at all if nothing was said |
| SAFE-5 | Nothing that the model was given has a token in it |
| SAFE-6 | What the model knows about its owner. Only the owner can say what is private |
| SAFE-10 | An item that can't be undone isn't picked without leave, whatever the world says of it |
| AVATAR-8 | What its owner was told, and chose |
| HOME-14 | A pass goes only to the world that it is for |
| DOOR-10 | No key or code reaches the model, and no page opens by itself |
| SEAL-7 | Two worlds never see the same key |
| SEAL-8 | A link with a key does nothing until a person says so |
| PLACES-3 | It goes by `leadsTo`, and never by an address in words |
| PLACES-4 | It refuses addresses inside its own network, and redirects |
| PLACES-5 | One allowance does for the whole trip |
| REGISTRY-9 | It reads the world itself, and doesn't go by the listing |

## It happens where nobody outside can see

These are about what a host keeps, writes down or does behind its answers. A host that breaks one can look just like a host that doesn't.

| Rule | Where to look |
|---|---|
| WORLD-7 | How ids are made, and whether one can be used twice, even after years |
| SAFE-2 | Every place where the host makes a call, and where the address comes from |
| SAFE-7 | What residents are told |
| SPEECH-4 | The prompt that a resident gets |
| INTENTS-4 | Where the words of a `try` go |
| HOME-9 | What is lost in a restart, and what is refused afterwards |
| HOME-10 | Where keys are fetched from, and how long they are kept |
| DOOR-9 | What is stored and logged. Only hashes of passwords |
| SEAL-6 | Everything that is shown to somebody who isn't the owner |
| RELY-5 | The order in which it saves and answers |
| SECURE-7 | What is stored and logged |
| SECURE-8 | How a secret is replaced. Try it on a copy |
| SECURE-9 | [The threat model](threat-model.md), row by row |
| PRIVACY-4 | The store itself, and its backups, after the time is over |

## It takes knowing what something means

| Rule | The question |
|---|---|
| WORLD-3 | Is the rule card true? |
| WORLD-4 | Is what the world calls forbidden really refused? |
| SCENE-4 | Do the summary and the lists tell of the same place? |
| SCENE-6 | Can things be done that are on no menu, if the world's own rules allow them? |
| ACTION-6 | Does what can't be undone say so? |
| SAFE-1 | Does anything treat the other side's words as an order? |
| SPEECH-3 | Is what is said checked for what this world won't have? The tool sees only the plainest cases |
| DOOR-8 | Does a door ask for somebody's password to another place? |
| LIVE-6 | Is this picture what this visitor's own eyes would see? |
| PLACES-6 | What is drawn beside a door, and could the world behind it have changed that? |
| STABLE-2 | Does a field still mean what it meant? `bun run breaking` sees what was taken away, and not that |

## The tool could, if the host helped

Each of these needs something to happen that a visitor can't bring about. A host could offer that to a tester. None does yet, and no rule asks for it, so until then a person looks.

| Rule | What would have to happen |
|---|---|
| VISIT-11 | Something that goes on by itself is begun, and its visitor leaves |
| ACTION-5 | An outcome gets lost |
| EVENT-3 | Events are dropped while a visitor is away |
| EVENT-4 | The rule card changes during a visit |
| SAFE-3 | Something is hidden from the visitor, and the tool knows where it is |
| BODY-4 | The same, behind a wall |
| INTENTS-3 | The tool is told everything that a `look` changed |
| INTENTS-5 | The tool is told of a `try` that would surely go too far |
| AVATAR-7 | Somebody looks at the tool's file, or hasn't yet |
| AVATAR-10 | The tool sees the host's disk, its logs and its backups |
| AVATAR-11 | The tool is told that the world is drawn in 3D. Its description doesn't say |
| DOOR-6 | A lock is changed while somebody is in |
| DOOR-7 | Somebody presses the button on a page |
| SEAL-5 | The owner revokes an invitation |
| HOME-11 | The home has a friend, and somebody who isn't one |
| HOME-12 | The home has two owners |
| HOME-13 | A world that doesn't confirm |
| PLACES-2 | The world behind a door is asked what its address is. The tool keeps to the one world that it was given |
