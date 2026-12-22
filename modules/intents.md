# `intents` 0.1

Three verbs. The world's `kinds` setting says which it takes.

| Kind | Verb | Example |
|---|---|---|
| `look` | Turn to face something. Nothing else happens | `{ "verb": "look", "target": "window" }`, or `"arguments": { "direction": "left" }` |
| `keep` | Go on doing something until told to stop | `{ "verb": "keep", "arguments": { "action": { "verb": "follow", "target": "basil" } } }` |
| `try` | Do something in your own words. The host decides what that would be here | `{ "verb": "try", "arguments": { "text": "look through the telescope" } }` |

A `keep` comes back as an action with `status: running`. Delete that action to stop it, and it becomes
`stopped`. It also ends when the visitor moves or leaves, or when the world ends it and says why in an
event.

A `try` that can't be done is refused, and the answer says what would work instead. The visitor's words
go to the host's referee and nobody else.
