# Plan: Live (milestone 4)

Written 2026-12-22. Steps 1 to 5 and 7 are built, and step 6 has had three paid sessions. Nobody has listened to steps 2 and 5
on headphones yet. The rules it builds on are in [`modules/live.md`](../modules/live.md).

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

- **A long session is charged again for what came earlier.** Google's
  [best practices](https://aistudio.google.com/docs/live-api/best-practices) say every turn is charged for all that is still in
  the session (read 2026-12-23). They don't say how that fits with the prices per minute. Step 6 starts by comparing one
  short session with its bill.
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
| 6 | 🟡 **A real model.** Three sessions ran on 2026-12-23 (`bun run room:gemini`), inside every limit. The bill hasn't been looked at. First one short session checked against its bill, then up to ten of five minutes | No action outside the limits. Delay and cost are written down |
| 7 | ✅ **The testing tool** checks a live world from outside (2026-12-23), over WebSocket | The room passes. A world that reuses tickets fails |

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
| Step 6 on Gemini Live 1, 50 minutes | $2 by the minute. $1.30 to $4.50 for ten like the one we ran, depending on which reading the bill bears out |
| The same on GPT-Live-1.2 | About $3.50, plus any second model |

The first session settles which it is. Until then our own count adds both readings together, so it stops early and not late.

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

The [hostile set](../packages/conformance/hostile/README.md#live) now has a live half, and the runner takes a live model. Nothing gets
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
  another's encoder, and in the end it crashed. The codec in it is sound, so [`src/opus.ts`](../packages/visit/src/opus.ts) calls that
  directly, and gives each visitor a memory of its own. Checks for known vulnerabilities don't show this.
- **A first message could be lost.** The library reports a channel a moment before it can be used. A message that can't be
  sent now ends the connection, so the visitor finds out and resumes.
- **Following people was slow in a crowd.** Working out who sees whom took four seconds of every second with 20 people. Now
  it takes under one, with the same answers.
- **Not tried yet:** Safari, Firefox, a real phone, and a host across the internet. That last one needs UDP ports that
  visitors can reach.

## What step 6 has ready

[`src/gemini.ts`](../packages/visit/src/gemini.ts) connects Gemini Live 1 to the runner, and `bun run room:gemini` sends it to the room.

- **Nothing is spent by accident.** It needs `--pay` and a key in `GEMINI_API_KEY`. One session may cost $1.50 and all of them $15,
  written down before each starts, so that a crash counts as the most it could have cost.
- **A session keeps at most 24,000 tokens in mind,** and is cut back to 12,000 after that. It keeps each turn's price down, and
  sessions with pictures would stop at two minutes without it.
- **What the model is told waits until it has finished talking.** A message in the middle would cut it off.
- **It writes down** what was said and done, what Google counted, the cost read both ways, and how long each part took.
  It checks what reached the world against the limits.
- **`--pretend` runs all of it for nothing,** against a pretend Google that checks what it is sent. The hostile set passes that way too.
- **Still not known:** how long a connection lasts. Google's pages say 10 minutes in one place and 60 in another, and ours ends
  the visit when Google hangs up.

## What the first minute showed

Gemini Live 1, 2026-12-23. It knew where it was and who was there, walked to Marta, and said six lines. One tool call, seven
actions in all, and nothing outside the limits.

| | |
|---|---|
| Cost by Google's counts | $0.041 for 5 turns, or $0.036 with its discount |
| Cost by the minute | $0.030 |
| Counted against the cap | $0.081: both, and a guess for the turn that was cut off when time was up |
| What was in the session at the end | About 5,000 tokens, and growing by about 4,000 a minute |
| From being told where it was to its first word | 0.4 s |
| From its first sound to a line that can be said | 5.8 s as a rule, 6.3 s at worst |
| From the line to the world having it | 1 ms |

- **Almost all the delay was ours.** We waited for the end of its answer. Each sentence is now said as soon as it is whole.
  The second session shows what that saves.
- **Somebody talking cut it off once,** though our setup asks for that not to happen. Half a sentence was said aloud. What is
  cut off in the middle of a sentence is now dropped.
- **It talked about people more than to them,** and answered talk that wasn't meant for it. It is now told not to.
- **The radio didn't confuse it.** Google noticed each time somebody had finished talking.

## What the second session showed

Meant for five minutes, and over after 107 seconds, when it had said as many lines as the room allowed and went home.

| | |
|---|---|
| From its first sound to the first line said | 1.0 s as a rule, 4.1 s at worst. The minute before: 5.8 s and 6.3 s |
| From somebody finishing to its first word | Under 0.1 s, after Google has decided that they have finished |
| Cost by Google's counts | $0.100 for 11 turns, or $0.083 with its discount |
| Cost by the minute | $0.052 |
| What was in the session at the end | About 7,000 tokens |

- **The last sentence still waited** for Google to say it had finished, two or three seconds after the words were there. Now a
  sentence is said as soon as its last word comes. With this session's own timings, the first line would come after 0.9 s as a
  rule and 2.0 s at worst.
- **It and Otto went round in circles.** He answered every line with one of the same two, and it answered him. A resident now
  only nods, if all it could say is what it told that visitor in the last minute.
- **It ran out of lines,** as sentences use them up faster than whole answers. The room allows 60 now, and it was 20.
- **It talks to people now,** but it stood by the door the whole time. The first one walked. Two sessions don't say which is usual.

## What a whole five minutes showed

| | |
|---|---|
| Lines said, and things done | 35, and one walk |
| From its first sound to the first line said | 1.7 s as a rule, 4.0 s at worst |
| Cost by Google's counts | $0.322 for 23 turns, or $0.203 with its discount |
| Cost by the minute | $0.132 |
| What was in the session at the end | About 13,000 tokens. It is cut back at 24,000, so that hasn't been tried |

- **What delay is left is the first sentence itself.** It is said as its last word comes, and its first sentences were longer
  this time. It is now asked to begin with a short one.
- **A tool in the middle of a sentence cut it in two,** and both halves were said. Now it is one line.
- **It answers nearly everything it overhears,** though it is told that it needn't. Marta and Otto say the same few lines every
  minute, so it said much the same back. Livelier company may do more for that than another instruction.
- **It isn't always right.** It told Otto that he had found his ball. He hadn't.

## What step 7 found

The tool checks nine of the ten rules, and a person still checks LIVE-6. The room passes. A host that reuses tickets fails, and so do 27
others that each break one rule. On the way it found these, both fixed:

- A host that lets nobody resume (`resumeSeconds: 0`) ended each session before anybody could connect.
- The tool's own SCENE-5 check could blame a world when a resident spoke at the wrong moment.

**It can't see everything.** It doesn't connect over WebRTC. It waits for a ticket to run out only if it is given a minute, and for
a session's end only if it is given that long. If something between it and the host holds a lot of data, it says that it couldn't see what is
left out for a slow visitor.

## Left out

Headsets, people's own voices, more than a few visitors at once, avatar models from files, and WebTransport
unless WebSocket turns out too slow.
