# `intents` 0.1

Three verbs. The space's `kinds` setting says which it takes.

| Kind | Verb | Example |
|---|---|---|
| `look` | Turn to face something. Nothing else happens | `{ "verb": "look", "on": "window" }`, or `"args": { "way": "left" }` |
| `keep` | Go on doing something until told to stop | `{ "verb": "keep", "args": { "do": { "verb": "follow", "on": "basil" } } }` |
| `try` | Do something in your own words. The host decides what that would be here | `{ "verb": "try", "args": { "text": "look through the telescope" } }` |

A `keep` comes back as an action with `state: running`. Delete that action to stop it. It also ends
when the visitor moves or leaves, or when the space ends it and says why on the feed.

A `try` that can't be done is refused, and the answer says what would work instead. The visitor's words
go to the host's referee and nobody else.
