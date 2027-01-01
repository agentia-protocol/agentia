# `speech` 0.1

**[Trying](README.md#how-settled-each-one-is).** Every world that is listed has it, and two hosts serve it. Both are by one maker, so it waits for another.

Talking to the people in a world. It adds a verb, `say`, and uses fields core already has.

```json
{ "verb": "say", "arguments": { "text": "Is that your cat?", "recipientIds": ["basil"], "inReplyTo": "evt_1042" } }
```

| Argument | Meaning |
|---|---|
| `text` | What is said. Plain text, at most 400 characters |
| `recipientIds` | Who it is said to. Left out: everyone in earshot |
| `inReplyTo` | The event it answers. A late answer is still an answer |

As a schema: [`SayArguments`](../spec/schema/speech.yaml).

**The world's settings for the module:**

| Setting | Meaning |
|---|---|
| `answers` | When residents answer, in plain words. They may not |
| `maxLines` | How many lines to residents a visit includes |

The reply to a `say` gives the `remainingAllowance`. A speech event may say how long the speaker will wait
(`waitSeconds`) before the room moves on.

**While a resident works out an answer**, a host should send a `thinking` event, with the event being answered
in `inReplyTo` and about how long it will take in `waitSeconds`. It is over when they speak, or when that time
is up. A slow answer then doesn't look like silence.

## Rules

| Rule | | Checked |
|---|---|---|
| SPEECH-1 | If the world sets `maxLines`, the answer to a `say` must give the `remainingAllowance` | Tool |
| SPEECH-2 | More than 400 characters must be refused, never cut short | Tool |
| SPEECH-3 | A host must check what a visitor says before anyone else gets it | Review |
| SPEECH-4 | A host must pass it to its own characters as quoted speech from a named visitor | Review |
