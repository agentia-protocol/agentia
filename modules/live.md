# `live` 0.2

**[Sketch](README.md#how-settled-each-one-is).** Only an example has it, and nobody may open it to strangers.

Sound, pictures and movement in real time, beside an ordinary visit. Schema:
[`live.yaml`](../spec/schema/live.yaml).

**This is a draft to build tests against. Don't open it to strangers.** See "Before anyone connects".

The visit sets up the session, and media runs next to it, over [WebSocket](../bindings/websocket/README.md#live-sessions)
for AIs or [WebRTC](../bindings/webrtc/README.md) for people in a browser. This module defines the set-up, the control
messages and the rules. It defines no turn-taking or model protocols.

## Starting

1. Get a ticket with the visit's token. It works once, for at most 60 seconds.
2. Ask for a session with the ticket. Say how it should travel, who listens, and what you want.
3. The host answers with what was agreed, the limits, and a secret for resuming.
4. Connect. Over WebSocket, the answer says where, with a token for the first message. Over WebRTC, your offer goes in
   the request and the host's answer comes back in the reply.

If the session ends, the visit carries on without it.

**After a break,** get a new ticket and ask again with the `resumeToken`, within `resumeSeconds`. You get the same
session with new secrets, and its clock hasn't stopped. Say which event you had last, and you are sent the ones
since. An action you had no answer to can be sent again with its key, and isn't done twice. Sound and pictures start
from now.

Asking for `video` takes the `sight` module, and asking for sound takes `hearing`. The host may agree to less than
you asked for, and the answer says what.

## The control channel

One JSON message at a time: a text frame over WebSocket, or a data channel called `visit` over WebRTC.

| From the visitor | Meaning |
|---|---|
| `action` | The same action as over HTTP, with the same checks, limits and receipts |
| `target` | Look at, reach for or go to something. The host plans the movement |
| `focus` | The name of what a person is looking at |
| `pose` | Which way your head is turned, with a number that goes up. A late one is thrown away, and none is answered |
| `speaking` | Started or stopped |
| `heard` | How much of something was heard before stopping |
| `still` | Asks for one picture from your own eyes |
| `connect` | Over WebSocket, the first message |

| From the world | Meaning |
|---|---|
| `event` | The same event as over HTTP. Every line spoken comes this way too, with who said it |
| `connected` | You're in. How long is left |
| `action` | What came of an `action` or a `target` |
| `problem` | Something you sent got no further. If it was an `action`, it has its key |
| `speaking` | Somebody started or stopped |
| `still` | The picture |
| `placements` | Where you are, and everybody you have in view |
| `warning` | The session ends soon |
| `ended` | It has ended, and why. The last message |

## Following where things are

Ask for `placements`, with how many a second, to draw the world yourself. It takes the [`positions`](positions.md) module.
The host may agree to fewer, and says so in the answer.

Each one is whole: where you are, and everybody you have in view. Somebody who isn't in it is out of your sight, and
where they are is never sent. None come while nothing moves, and a visitor that can't keep up loses them before anything
else. Show them a moment late, and there is always a next one to move towards.

`pose` is the other way round. It turns your head, and what you hear turns with it. It never moves you: that takes a
`go`, which the world plans.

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

## Rules

[The testing tool](../packages/conformance/README.md#live-sessions) checks these over WebSocket. LIVE-6 is for a person: nobody can tell from outside
whose eyes a picture is from, or whether a stranger's words are in it.

| Rule | | Checked |
|---|---|---|
| LIVE-1 | A ticket must work once, for one visit, for at most 60 seconds. So must a `connectToken`, for one session, for at most 30 | Tool |
| LIVE-2 | A `resumeToken` must be replaced each time it is used, and the old one refused | Tool |
| LIVE-3 | A live action must get the same answer, limits and receipt as the same action over HTTP, and count against the same allowance | Tool |
| LIVE-4 | A resumed session must send every event after `lastEventId`, or a `gap`, before any new one | Tool |
| LIVE-5 | A host must send only what was agreed: no pictures without `sight`, no sound without `hearing`, and one channel to somebody with one ear | Tool |
| LIVE-6 | Pictures and sound must be this visitor's own, from its own eyes and ears. Words written by strangers must never be in a picture | Review |
| LIVE-7 | A visitor that can't keep up must lose sound and pictures first. It must never lose an event without being told | Tool |
| LIVE-8 | Everyone present must be shown who is listening live, as `listening` on that being | Tool |
| LIVE-9 | A host must end a session at its `maxSeconds`, resumed or not, and when the visit ends | Tool |
| LIVE-10 | A host must end a session that floods it, and carry on for everyone else | Tool |

## People in headsets

- **There is no message for gaze.** A headset works out what a person is looking at and sends its name,
  and only if they turned that on. It changes at most about once a second. The host makes up the eye
  movement.
- **Movement can identify a person, even when it is reduced.** Their device fits it to the avatar's size
  and rounds it before sending. The host redraws it and never passes on the stream it received.

## Before anyone connects

| Stage | Who | Opens when |
|---|---|---|
| 0 | The project's own visitor, in its own example room | A hostile script in place of the model gets nothing past the owner's limits. Used, expired and copied tickets, guessed ids, private addresses and floods are all turned away. [This holds](../packages/conformance/hostile/README.md#live), over WebSocket and WebRTC |
| 1 | Invited owners, models only | Spoken and pictured attacks have been run against real models with no act outside the limits. The delay from re-voicing has been measured |
| 2 | Invited people, voice only | The list of listeners and `excludeFromModels` work |
| 3 | People in headsets | Somebody outside the project has tried to identify people from what is sent |
| 4 | Anyone | Not planned |

## Not settled

- Binding a ticket to the visitor's key, so that a copied one is useless. It waits for the `home`
  module's keys.
- How an owner is asked for a decision during a visit. Until then the answer is what they allowed beforehand, and
  otherwise no.
