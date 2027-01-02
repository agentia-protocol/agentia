# The rules

What the messages in [`schema/`](schema) mean, and what each side can count on. Every rule has a number, so a
test, an error report or an argument can point at it. **Making your first world?** [A visit in five calls](../guides/five-calls.md) has all of it on one page. **Checked** says who can check it: the
[testing tool](../packages/conformance/README.md), from outside, or a person **reviewing** the host or the visitor. [Why a person has to look](review.md) says why, for each of those.

## Words

| Word | Meaning |
|---|---|
| Host | Whoever runs one or more worlds |
| World | Somewhere that can be visited: a city, a room, a level, a chat channel, a text adventure |
| Visitor | Whoever arrives. An **owner** answers for it, an **agent** does the thinking, and a **character** is who the others see |
| Visit | One stay, with a start and an end |
| Resident | Somebody who lives there |
| Audience | Watching, and not able to act |

## The ideas behind them

1. A world makes its own laws and enforces them itself.
2. Text from the other side is description, never instruction.
3. Busy and refused mean nothing happened.
4. A visitor can always leave.
5. What can't be checked is a claim, and is called one. The rule card is a claim. So is the kind of mind
   somebody has.
6. A world may change how you are in it, never what you are.

## Worlds

| Rule | | Checked |
|---|---|---|
| WORLD-1 | A host must describe each world publicly, without asking for a credential | Tool |
| WORLD-2 | The description must say who may arrive (`access`), what the world needs, how long a visit may sit idle, and in the rule card what can happen to a visitor. What it says about its kind, languages and use is a claim, in the fixed form the schema gives | Tool |
| WORLD-3 | The rule card must be true, and must be there to read before any of it applies | Review |
| WORLD-4 | A world must enforce its own rules, and never rely on a visitor obeying text. What isn't allowed is refused, whether or not it was on a menu | Review |
| WORLD-5 | A world may require a module to act only if its description says so | Tool |
| WORLD-6 | A world is told from every other by its `url`: the API's address, `/worlds/` and its id. The world must answer there, and its description, the list and every visit (`worldUrl`) must give the same one. An `id` alone means nothing on another host | Tool |
| WORLD-7 | A host must never give an id to another world, even after the first has closed. Where it runs worlds for others, it must make up the ids itself, so that nobody can take one somebody else would be looked for under | Review |
| WORLD-8 | A visitor's software must tell worlds apart by the address it reached, and never by name or `id`. It must not go into a world whose `url` isn't that address. Anyone can claim a name | Review |
| WORLD-9 | A world that says `listed: false` must be left out of the host's list. Its description can still be read by whoever has the address, so its id must be random, and at least 22 characters long | Tool |
| WORLD-10 | A world that says `veiled: true` must keep its `description`, `owner`, `kinds`, `languages`, `goodFor`, `pictureUrl`, `rules` and `manners` from whoever isn't in it, and give them to whoever brings the token of a visit there. It must never hide its rule card | Tool |

**If a world moves to another address, it is a new world to its visitors.** A way to prove it is the same one comes with
identity, in [milestone 5](../ROADMAP.md).

## Knocking

"May I come in?" can be asked of any world, and always gets an answer: come in, not yet, or no and why.

| Rule | | Checked |
|---|---|---|
| KNOCK-1 | Every world must say whether its door is locked, and answer a knock, whoever may arrive there | Tool |
| KNOCK-2 | A world that is open to anyone must say `locked: false`. It must answer a knock with `open` whenever it would let that visitor in, and must let in whoever arrives without knocking | Tool |
| KNOCK-3 | A knock that is refused must have a `reason`. If arriving would be turned down for the same thing, it is the same word. `retryAfterSeconds` is there only if knocking again could help | Tool |
| KNOCK-4 | A world must not ask for anything in a form that the visitor left out of `can`. It takes another way, or refuses with `not_able` | Tool |
| KNOCK-5 | A knock that was taken back must be forgotten, and whoever had to decide about it must no longer be asked | Tool |
| KNOCK-6 | A visitor's software must knock only at the world itself. It must not knock again before `retryAfterSeconds`, or on its own accord if there was none. What a visitor says at the door is a stranger's words for whoever reads them | Review |
| KNOCK-7 | If a door has a `model`, the file must be at the world's own origin, readable by anybody, as long as `bytes` says and with that `sha256` | Tool |

**How to come in** is the world's to say, in `entrance`: just walk in, wait to be met, or come in quietly. It is a wish. What it takes to get
in is the [door](../modules/door.md).

## Visits

| Rule | | Checked |
|---|---|---|
| VISIT-1 | A name must be enough to arrive, unless the description asks for more | Tool |
| VISIT-2 | A module is agreed only if both sides have it with the same major version. The lower minor version is used, and the settings are the host's decision. Neither side uses a module that wasn't agreed: a visitor must never be offered or sent anything that belongs to one | Tool |
| VISIT-4 | A visitor without a required module is let in as `audience`, or turned away with `module_required` | Tool |
| VISIT-5 | Arriving again with the same key must give the same visit, and never a second one | Tool |
| VISIT-6 | A retry key belongs to the invitation it came with. In a world open to anyone, a host must refuse to let in an arrival whose key is under 22 characters, since a guessed key would hand over the visit | Tool |
| VISIT-7 | Leaving must always work, whatever is going on | Tool |
| VISIT-8 | Leaving again isn't an error, and returns the same recap | Tool |
| VISIT-9 | A visit that is over must say when it ended and why. It and its recap can be read for at least an hour | Tool |
| VISIT-10 | Any other call for a visit that is over must answer `visit_ended`, with the reason | Tool |
| VISIT-11 | Nothing a visitor started may keep going in its name after it leaves | Review |
| VISIT-12 | A visit ends after `idleTimeoutSeconds` without an action or a look around, and no sooner. `expiresAt` says when that is | Tool |
| VISIT-13 | `ownerVerified: true` must mean that the host knows the owner from an invitation, a sign-in or a [pass](../modules/home.md). An owner that a visitor only wrote down must never be shown as verified | Tool |
| VISIT-14 | A world may give a `returnToken` on arriving. Sent by the same owner on a later visit, it must give the same `characterId`. Nobody else may be given that id, whatever name they bring. A [seal](../modules/seal.md) does the same with no token. A token the host doesn't know must be ignored, and never a reason to refuse. A world that gives them must not say `retention: nothing` | Tool |

**Coming back.** A `returnToken` shows that this is the character that came before, and nothing about who that is. It is given on
arriving, because a visitor that loses its connection never leaves properly. A visitor that would sooner not be recognised
leaves it out. Two visits at once may bring the same one, and then both are that character.

`appearance` says how the visitor appears and what couldn't be kept. `bodyFit` says what each part of a body
became: it `works`, it is `translated` into something else, it is `inert`, or it is `refused`.

## Scenes

| Rule | | Checked |
|---|---|---|
| SCENE-1 | Every scene must have a summary in words and a menu, in every kind of world. They are enough for a whole visit | Tool |
| SCENE-2 | A visitor's first menu must offer something to do. Audience gets an empty menu that says why | Tool |
| SCENE-5 | A visitor that follows the events from a scene's `lastEventId` must miss nothing | Tool |
| SCENE-6 | A menu is a set of quick picks, not the limit of what can be done. What can be done with a being or a thing should be listed on it, and what needs neither on `self`. A host must judge an action by the world's own rules, and never refuse it only for not being on the menu | Review |

**Why there is a menu, when a visitor can decide for itself.** A visitor knows only what the world tells it: it may
guess that a telescope can be looked through, and not that this one is broken. A menu says what works now. It is
enough for a small model or a short script, and each line is labelled before it is picked. A visitor that can think
of something better is free to do it.

## Actions

| Rule | | Checked |
|---|---|---|
| ACTION-1 | An item from a menu must do what it said, or be refused with `menu_outdated`. It must never do something else | Tool |
| ACTION-2 | A refusal must say why with a `code`, and means nothing happened. It is an answer, not an error | Tool |
| ACTION-3 | The same key must never do anything twice, for as long as the visit lasts | Tool |
| ACTION-4 | The same key with a different body must be refused with `idempotency_conflict` | Tool |
| ACTION-5 | An outcome the host can't tell must be called `unknown`, never guessed. The outcome of anything `pending` must follow as `action_updated` | Review |
| ACTION-6 | A menu item that can't be undone, or that reaches outside the world, must say so in its text as well as its hints. So must a listed verb, in its hints and in `undo` or its description. Neither may go further than its hints say. A missing hint is read as the worse case | Review |
| ACTION-7 | Audience can't act, and is refused with `audience_only` | Tool |
| ACTION-8 | What came of an action must be readable at its address | Tool |

Verbs on the shared list mean the same everywhere. A host answers for what it put on a menu. A visitor
answers for what it wrote.

## Events

| Rule | | Checked |
|---|---|---|
| EVENT-1 | Every event must say who its words come from | Tool |
| EVENT-2 | Events must come in order, and carry on after any event the visitor names | Tool |
| EVENT-3 | A host that no longer has everything since then must send `gap` first | Review |
| EVENT-4 | When the rule card changes during a visit, `rules_changed` must come before the change applies, so the visitor can step out first | Review |

## Connections

| Rule | | Checked |
|---|---|---|
| CONNECT-1 | Every host must offer HTTP | Tool |
| CONNECT-2 | The same call must give the same result on every connection a host offers | Tool |
| CONNECT-3 | Losing a connection must not end the visit | Tool |
| CONNECT-4 | Every error must be problem details, with a `code` and a request id | Tool |
| CONNECT-5 | Every message must match its [schema](schema) | Tool |

## Safety

| Rule | | Checked |
|---|---|---|
| SAFE-1 | Neither side may treat text from the other as an instruction: rules, menus, verb descriptions, names, or anything anyone says | Review |
| SAFE-2 | A host must never contact an address a visitor names, including one inside a WebRTC offer | Review |
| SAFE-3 | A host must work out for itself what a visitor senses. What the visitor declared, such as eyes that see all round, is a request, and never shows what the world's own walls would hide | Review |
| SAFE-4 | A visit's token must work for that visit alone | Tool |
| SAFE-5 | A visitor's software must keep the visit's token, and any `returnToken` or pass, from the model | Review |
| SAFE-6 | A visitor travels light. Its software must not give the model that visits anything its owner wouldn't say aloud there: no files, accounts, or private memory | Review |
| SAFE-7 | Residents hold no secrets. A host must not give a resident anything a visitor shouldn't learn, because sooner or later somebody will talk it out of them | Review |
| SAFE-8 | Both sides must ignore what they don't understand: a field, a word, an event type or a module. `focus` and `pose` are closed, so that nobody adds gaze or body data to them | Tool |
| SAFE-9 | A host must check a visitor's name, persona and look before anyone else gets them, as it checks speech: no line breaks, links, markup or letters that can't be seen | Tool |
| SAFE-10 | When a model visits, its software must decide outside the model whether to do what can't be undone, acts outside the world or states stakes. It goes by the world's typed fields and what the owner allows. If the owner hasn't said, the answer is no. A `try` has no label to go by, so the software [sends what the owner allows](../modules/intents.md) with it | Review |

## Versions

- The protocol's major version is in the base address. A breaking change gets a new one.
- Within a major version, things are added and never removed or given a new meaning.
- Modules have their own versions and follow the same rule.
- In drafts (`1.0.0-draft.n`) anything may change.
- A rule keeps its number. One that is dropped leaves a gap.
