# `live` 0.1

Sound, pictures and movement in real time, beside an ordinary visit. Schema:
[`live.yaml`](../spec/schema/live.yaml).

**This is a draft to build tests against. Don't open it to strangers.** See "Before anyone connects".

The visit sets up the session, and media runs on WebRTC next to it. This module defines the set-up,
the control messages and the rules. It defines no codecs, turn-taking or model protocols.

## Starting

1. Get a ticket with the visit's token. It works once, for at most 60 seconds.
2. Send a WebRTC offer with the ticket, and say what you want.
3. The host answers with what was agreed, the limits, and a secret for resuming.

If the session ends, the visit carries on without it.

## The control channel

One JSON message at a time, on a data channel called `visit`.

| From the visitor | Meaning |
|---|---|
| `action` | The same action as over HTTP, with the same checks, limits and receipts |
| `target` | Look at, reach for or go to something. The host plans the movement |
| `focus` | The name of what a person is looking at |
| `pose` | Head and hands, for people in headsets |
| `speaking` | Started or stopped |
| `heard` | How much of something was heard before stopping |
| `still` | Asks for one picture from your own eyes |

| From the world | Meaning |
|---|---|
| `event` | The same event as over HTTP. Every line spoken comes this way too, with who said it |
| `action` | What came of an `action` |
| `speaking` | Somebody started or stopped |
| `still` | The picture |
| `warning` | The session ends soon |

## Assume the model has been talked round

Sound and pictures don't say who their words come from, and instructions can be hidden in both. So
nothing here relies on a model noticing.

**The visitor's side must:**

- give the live model three tools (act, target and leave), and attach nothing else: no files,
  accounts, memory, connectors or other tools. A second model that reasons for it is held to the same
- decide outside the model, from typed fields and the owner's limits, anything that can't be undone,
  acts outside the world, gives something away or raises the stakes. **With no answer, the answer is no**
- reach only the world and the model's provider
- cap the minutes, the spending and the acts per minute
- write notes about the visit from typed events, marked as coming from that world

**The host must:**

- make a ticket work once, for one visit, and make session ids unguessable
- only answer connection checks, never start them, and drop private and local addresses in an offer
- carry all media itself, so visitors never connect to each other
- never refuse a visitor for connecting through a relay
- drop any track that wasn't agreed
- check every `action` exactly as it does over HTTP
- show everyone present who is listening, whether they are a person or a model, and whose model
- leave a person who asks for `excludeFromModels` out of what models hear, and send models their words only
  if they allow `shareTranscriptWithModels`
- keep no sound, pictures or movement unless the rule card says so

**By default a host re-voices visitors:** what they say is transcribed, checked and spoken again in a
voice the host gives them. Their own voice is relayed only between people who have each agreed. Models
always get the re-voiced one. Words written by strangers are left out of the pictures a model gets, and
sent as typed text.

## People in headsets

- **There is no message for gaze.** A headset works out what a person is looking at and sends its name,
  and only if they turned that on. It changes at most about once a second. The host makes up the eye
  movement.
- **Movement can identify a person, even when it is reduced.** Their device fits it to the avatar's size
  and rounds it before sending. The host redraws it and never passes on the stream it received.

## Before anyone connects

| Stage | Who | Opens when |
|---|---|---|
| 0 | The project's own visitor, in its own example room | A hostile script in place of the model gets nothing past the owner's limits. Used, expired and copied tickets, guessed ids, private addresses and floods are all turned away |
| 1 | Invited owners, models only | Spoken and pictured attacks have been run against real models with no act outside the limits. The delay from re-voicing has been measured |
| 2 | Invited people, voice only | The list of listeners and `excludeFromModels` work |
| 3 | People in headsets | Somebody outside the project has tried to identify people from what is sent |
| 4 | Anyone | Not planned |

## Not settled

- Binding a ticket to the visitor's key, so that a copied one is useless. It waits for the `home`
  module's keys.
- A WebSocket fallback for servers that don't speak WebRTC.
- How an owner is asked for a decision during a visit.
