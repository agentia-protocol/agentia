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

## Rules

| Rule | | Checked |
|---|---|---|
| INTENTS-1 | A kind that isn't in `kinds` must be refused with `unsupported_action` | Tool |
| INTENTS-2 | A `keep` must come back `running`, and be `stopped` once its action is deleted | Tool |
| INTENTS-3 | A `look` must do nothing but turn the visitor | Review |
| INTENTS-4 | The words of a `try` must go to the host's referee and nobody else | Review |
