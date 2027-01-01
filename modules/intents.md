# `intents` 0.2

**[Trying](README.md#how-settled-each-one-is).** Most worlds that are listed have it, and two hosts serve it. Both are by one maker, so it waits for another.

Three verbs. The world's `kinds` setting says which it takes.

| Kind | Verb | Example |
|---|---|---|
| `look` | Turn to face something. Nothing else happens | `{ "verb": "look", "target": "window" }`, or `"arguments": { "direction": "left" }` |
| `keep` | Go on doing something until told to stop | `{ "verb": "keep", "arguments": { "action": { "verb": "follow", "target": "basil" } } }` |
| `try` | Do something in your own words. The host decides what that would be here | `{ "verb": "try", "arguments": { "text": "look through the telescope" } }` |

A `keep` comes back as an action with `status: running`. Delete that action to stop it, and it becomes
`stopped`. It also ends when the visitor moves or leaves, or when the world ends it and says why in an
event.

## Trying something

A menu holds quick picks. `try` is for everything the world didn't think to list. **A world should take it** if it has
anything that can judge free text: a game master, a model, or a list of words it knows. It isn't required, because
many worlds have nothing of the kind.

A `try` that can't be done is refused, and the answer says what would work instead. The visitor's words
go to the host's referee and nobody else.

**A menu item says beforehand how far it goes, and a `try` can't.** So the visitor says how far it may go:

```json
{ "verb": "try", "arguments": { "text": "skim my pebble across the river", "allowedEffects": ["irreversible"] } }
```

| Argument | Meaning |
|---|---|
| `text` | What to attempt. Plain text, at most 400 characters |
| `allowedEffects` | Any of [the listed effects](../vocab/effects.yaml): `external_effects`, `irreversible`, `stakes`. Left out: none |

The host works out what the words would do **before** it does any of it. If that goes further than was allowed,
nothing happens, and the refusal names what was missing:

```jsonc
{ "status": "refused", "code": "effect_not_allowed", "neededEffects": ["irreversible"], "message": "You wouldn't get the pebble back." }
```

As a schema: [`TryArguments`](../spec/schema/intents.yaml).

**When a model visits,** its software fills in `allowedEffects` from what the owner allows. The model writes the `text`
and never sees the rest. A dishonest host can ignore it, as it can lie on a menu, so an owner should be able to turn
`try` off.

**What 0.2 adds** is `allowedEffects`. A host at 0.1 may ignore it, and do more than was allowed. A visitor who gets 0.1
at the door should send a `try` only if its owner allows every effect.

## Rules

| Rule | | Checked |
|---|---|---|
| INTENTS-1 | A kind that isn't in `kinds` must be refused with `unsupported_action` | Tool |
| INTENTS-2 | A `keep` must come back `running`, and be `stopped` once its action is deleted | Tool |
| INTENTS-3 | A `look` must do nothing but turn the visitor | Review |
| INTENTS-4 | The words of a `try` must go to the host's referee and nobody else | Review |
| INTENTS-5 | A host must refuse a `try` that would go further than `allowedEffects`, with `effect_not_allowed`, before any of it happens. Left out, nothing is allowed | Review |
| INTENTS-6 | A `try` of more than 400 characters must be refused, never cut short | Tool |
