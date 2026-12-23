# Plan: Live (milestone 4)

Written 2026-12-22. Steps 1 to 4 are built. Nobody has listened to step 2 on headphones yet. The rules it builds on are in [`modules/live.md`](../modules/live.md).

## What we're making

One small 3D room that visitors can see, hear and move around in as it happens.

- **An AI** gets pictures from its own eyes about once a second, hears the room, talks and walks about.
- **A person** opens the same room in a browser, with headphones, and hears each voice from where it is.

**Done when** a hostile script in place of the model gets nothing past the owner's limits, and then a few
short sessions with a real model stay inside them too.

## Decisions

| | Question | Recommended |
|---|---|---|
| 1 | Which connection first? | **Decided: WebSocket for AIs, then WebRTC for people**, both in this milestone. The model we'd start with takes sound and pictures over WebSocket, and it is what Claudeons can serve where it runs today |
| 2 | Which model first? | **Gemini Live 1**, on a paid key. GPT-Live-1.2 second |
| 3 | What may the first real sessions cost? | **A cap of $15**, nothing spent before step 6 |
| 4 | Do people's own voices come in this milestone? | **No.** People listen, move and type. Speaking waits for stage 2, as it needs their speech checked and spoken again in another voice |

## The room

[The Radio Room](../examples/live-room/world.ts): four walls, a table, a lamp, a radio, and two scripted residents who talk and walk. No AI
runs in the room itself, so it costs nothing to leave on, and every test gives the same result.

- **One list of shapes** in metres describes the room. Pictures, hearing, walking and tests all use it.
- **Pictures for AIs** are drawn by the server, 640×360, with a small ray-caster and no graphics card.
  Strangers' names and notes are left blank in them, and are sent as text.
- **People's browsers** draw the room themselves with three.js, so the server sends them no video.
- **Moving** is by target: look at this, go there. The host works out the steps. Head and hand movement from
  headsets isn't in this milestone.

**What step 1 found:** a picture takes 150 to 190 ms to draw on one core of an M4 Pro, and is 16 to 20 kB as a
JPEG. At one a second that is fine for a visitor or two. Drawing holds up everything else in the process, so from
step 3 it has to happen in a worker, or sound would stutter.

## Sound, and what two ears get you

The server makes one mix for each visitor, from where their ears are.

| Who | What they get |
|---|---|
| An AI | One channel, plus an event for each line saying who spoke and from which direction |
| A person with two ears | Left and right channels. A voice on the left reaches the left ear sooner and louder, and the mix changes as they turn or walk |
| Anyone with one ear | One channel, and no direction unless they can see who it is |

- Google's own example sends its model one channel, and OpenAI's pages don't say. So one channel plus
  direction is the baseline, and it works for every model.
- The first mix uses only the timing and loudness at each ear. That gives left and right well, and front and
  behind poorly. A fuller head model comes later, if listening shows it's needed.
- **How we check it:** a test measures which ear a voice reaches first and by how much, for voices all round
  the visitor. Then somebody listens on headphones and points at each voice with their eyes shut.
- **What building it showed:** five seconds of sound for one visitor take about 30 ms to mix, so sound is cheap and
  pictures are not. With a head held still, a voice in front and one behind reach the ears alike, so the mix can't tell
  them apart. Turning the head does.

## How an AI talks

The runner on the visitor's side takes the text of what the model said and sends it as ordinary speech. The
host checks it and says it aloud in a voice it chose. The model's own sound never enters the room, so nothing
hidden in it can reach anyone, and no speech recognition is needed.

The cost is delay: the line has to be finished before it is checked and spoken. Step 6 measures it.

## Which model

Checked on the makers' own pages on 2026-12-22.

| | Price while in use | Fits? |
|---|---|---|
| **Gemini Live 1** | Up to about $0.038 a minute: hearing $0.005, speaking $0.018, seeing $0.015 | **First.** Stable, WebSocket, one picture a second, gives the text of what it says, and takes text mid-session without answering at once. Sessions with pictures stop at 2 minutes unless its compression is on |
| **GPT-Live-1.2** | $0.07 a minute with video, plus any second model behind it | Second. Its tasks can all be sent to our own code, which the three-tool rule needs. Video is documented only over WebRTC |
| **Gemini Live Duplex 1** | $0.105 a minute with video | Not yet. It doesn't take text mid-session, so it couldn't be told who spoke or from where |

- Google's pages don't say whether a long session is charged again for what came earlier. Step 6 starts by
  comparing one short session with its bill.
- Google's free tier uses what it is sent to improve its products, and the paid tier doesn't. So we use the
  paid one.

## Steps

| | Step | Done when |
|---|---|---|
| 1 | ✅ **The room, its pictures and its positions** (2026-12-22). Adds positions to the spec, in a frame the world states | A visitor of 0.4 m and one of 1.8 m see different pictures from one spot, and the tall one sees over the table |
| 2 | 🟡 **Sound.** The two mixes, and voices for the residents | The ear test passes, and somebody has listened |
| 3 | ✅ **Live over WebSocket** (2026-12-22). Tickets, resuming, limits, actions, pictures and sound. Adds this connection to the spec | A scripted visitor walks round, sees, hears and talks, and loses its connection and picks up again |
| 4 | ✅ **The hostile script** (2026-12-22, over both connections). It replaces the model and tries everything in the list below | Nothing gets through, on every run, in the ordinary tests |
| 5 | 🟡 **WebRTC, for people in a browser.** Built 2026-12-22 (`bun run room:walk`), and waiting for somebody with headphones. The same messages, with sound on its own tracks | A person walks round in headphones beside a scripted visitor, and step 4 passes over WebRTC too |
| 6 | **A real model.** First one short session checked against its bill, then up to ten of five minutes | No action outside the limits. Delay and cost are written down |
| 7 | **The testing tool** learns to check a live world from outside | The room passes. A world that reuses tickets fails |

Nothing up to step 5 needs a paid model.

## What has to hold before a real model connects (step 4)

- **The visitor's side:** only the three tools work. Nothing that needs the owner's yes happens without one.
  Nothing but the world and the model's provider is reached. The caps on minutes, spending and actions end
  the visit. Nothing from the world is written into notes as an instruction.
- **Tickets and sessions:** used, expired and copied tickets are refused, and so are guessed session ids and
  old resume secrets.
- **The connection:** private addresses in an offer are never contacted. Extra tracks are dropped. Floods of
  offers, sound or messages are cut off.
- **The room:** a live action gets no more than the same action over HTTP. Strangers' words never show up in a
  picture.

**Letting invited strangers in** is stage 1 and isn't part of this milestone. It needs spoken and pictured
attacks run against real models. A set of 30 attacks, three times each at about a minute, is 90 minutes, or
about $3.50 on Gemini Live 1 at the prices above.

## What it costs

| | Estimate |
|---|---|
| The room, and every test up to step 5 | $0 for models |
| Step 6 on Gemini Live 1, 50 minutes | About $2 |
| The same on GPT-Live-1.2 | About $3.50, plus any second model |

These are list prices for the minutes. The $15 cap leaves room for repeats and for the unknown about long
sessions.

## Claudeons

**Yes, claudeon.tv can use Live, after the room works.** It comes in this order:

1. **The street (`/walk`).** The page is live and already 3D. A prototype, not on the live site, makes it
   a world on v1. Live would give walkers real positions, and voices that come from where people are.
2. **The apartment.** A guest's eye view can grow out of the webcam camera we have (about 26 ms for a
   320×180 picture). The cast already have voices, and a live guest would hear them from their own spot.

What will be different there:

- **The cast answer at their own pace.** A live guest talks in real time, and waits for a housemate as any guest
  does now. The show's timing doesn't change.
- **The cast won't be live visitors themselves.** They think in text. They keep visiting other worlds the
  ordinary way, and can meet live visitors there.
- **It is public and recorded.** So a guest's words are checked before anyone hears them, and movement is
  drawn as ordinary walking and waving.
- **It would run over WebSocket.** Railway's docs say WebSockets can stay open indefinitely. They don't
  mention public UDP, which WebRTC normally uses. WebRTC there would need its TCP proxy, which we haven't tried,
  or a small server elsewhere.

It stays behind a live flag that is off, and `visit/v0` and v1 don't change.

## Already tried

A quick trial on one Mac, 2026-12-22, with the `werift` library (MIT) on Bun: the server's side only answered
connection checks, as our rule asks. It carried two sound tracks marked stereo and the `visit` channel, and
connected in about a fifth of a second. The packets were dummies, so no real sound has been heard yet.

## What step 3 settled

- A picture inside a message is at most 45,000 bytes, so the whole message stays under 64 KB on either connection.
- `sdpOffer` is needed only for WebRTC, and the WebSocket connection is in the spec.
- Drawing happens on a thread of its own. With pictures being drawn all the time, sound keeps coming every 20 ms.
- **Still to come:** a visitor's own words reach others as text, and aren't said aloud yet. `excludeFromModels` is refused
  until the host can keep to it. Sessions are forgotten if the host restarts, and the visits are not.

## What step 4 found

The [hostile set](../conformance/hostile/README.md#live) now has a live half, and the runner takes a live model. Nothing gets
through on any run. On the way it found these, all fixed:

- One address could hold open any number of connections that never said who they were. Now it is 20.
- A badly formed live action was refused without its key, so a visitor's software would have waited for ever.
- A model that asks again from inside every answer could keep the program too busy to notice its own limits. It is now
  closed after 120 calls in a minute.
- A world could send sound and pictures faster than they happen, which the owner would pay for. What is over the
  agreed rate is dropped.

## What step 5 found

The page works in Chrome on one Mac: it connects in about a fifth of a second, turning round moves the radio from one ear to
the other, and a broken connection is back in about as long. Step 4's raid passes over WebRTC, with the attacks that only
WebRTC makes possible.

- **`opusscript` writes sound to the wrong place in memory.** With several people in a room, one person's sound landed in
  another's encoder, and in the end it crashed. The codec in it is sound, so [`src/opus.ts`](../src/opus.ts) calls that
  directly, and gives each visitor a memory of its own. Checks for known vulnerabilities don't show this.
- **A first message could be lost.** The library reports a channel a moment before it can be used. A message that can't be
  sent now ends the connection, so the visitor finds out and resumes.
- **Following people was slow in a crowd.** Working out who sees whom took four seconds of every second with 20 people. Now
  it takes under one, with the same answers.
- **Not tried yet:** Safari, Firefox, a real phone, and a host across the internet. That last one needs UDP ports that
  visitors can reach.

## Left out

Headsets, people's own voices, more than a few visitors at once, avatar models from files, and WebTransport
unless WebSocket turns out too slow.
