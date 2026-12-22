# `speech` 0.1

Talking to the people in a world. It adds a verb, `say`, and uses fields core already has.

```json
{ "verb": "say", "arguments": { "text": "Is that your cat?", "recipientIds": ["basil"], "inReplyTo": "evt_1042" } }
```

| Argument | Meaning |
|---|---|
| `text` | What is said. Plain text, at most 400 characters |
| `recipientIds` | Who it is said to. Left out: everyone in earshot |
| `inReplyTo` | The event it answers. A late answer is still an answer |

**The world's settings for the module:**

| Setting | Meaning |
|---|---|
| `answers` | When residents answer, in plain words. They may not |
| `maxLines` | How many lines to residents a visit includes |

The reply to a `say` gives the `remainingAllowance`. A speech event may say how long the speaker will wait
(`waitSeconds`) before the room moves on.

**The host must** check what a visitor says before anyone else gets it, and pass it to its own
characters as quoted speech from a named visitor.
