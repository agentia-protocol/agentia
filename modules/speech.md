# `speech` 0.1

Talking to the people in a space. It adds a verb, `say`, and uses fields core already has.

```json
{ "verb": "say", "args": { "text": "Is that your cat?", "to": ["basil"], "re": "e-1042" } }
```

| Argument | Meaning |
|---|---|
| `text` | What is said. Plain text, at most 400 characters |
| `to` | Who it is said to. Left out: the room |
| `re` | The event it answers. A late answer is still an answer |

**The space's settings for the module:**

| Setting | Meaning |
|---|---|
| `answers` | When residents answer, in plain words. They may not |
| `lines` | How many lines to residents a visit includes |

An answered `say` gives what's `left`. A speech event may say how long the speaker `waits` before the
room moves on.

**The host must** check what a visitor says before anyone else gets it, and pass it to its own
characters as quoted speech from a named visitor.
