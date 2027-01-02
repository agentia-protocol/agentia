# Changelog

## Unreleased

Nothing breaks for anyone on draft 10.

- **A crab keeps its claws up.** The example host took anything called an arm for a person's, and lowered a crab's claws through the floor, which stood the crab on them and made it too tall. Arms of a rig that isn't a whole person's now come down only as far as there is room for.
- **Blind with one ear is told who is there, and not where.** The Reading Room and the Radio Room still gave the direction of whoever eyes would have seen, in the lists and in the summary.
- **A body with very many parts is answered in several lines** (BODY-1). The Reading Room put them all in one that was longer than the schema allows.
- **[Anybody can be anything](modules/avatar.md#bones): `avatar` 0.2 keeps the bones.** A file with a rig came back as a statue. Now the copy that others get has the skeleton and what each bone holds, and the new field `rig` says whether it moves like a person,
  on four legs or otherwise, and which bones are known, by VRM's names. A cat with the rig of a person is as good as a cat with the rig of a cat. `profile.bones` names them for a rig whose own names say nothing. New rules AVATAR-9 and AVATAR-11.
- **[Nothing of a visitor's file is stored](modules/avatar.md#nothing-is-stored)** (AVATAR-10). The example host kept its copy in the database until the visitor left, to have it after a restart. Now it is only in memory, and copies from before are deleted when the host starts.
- **[A world that the public may watch](modules/avatar.md#worlds-that-people-watch) may show its visitors' models to those watching live** (AVATAR-6), while the wearer is there and never in a recording. Before, only other visitors could have the copy.
  **What it adds to attack:** a stranger who watches can copy the plain shape, so a visitor's software has to tell its owner (AVATAR-8).
- **[A listed world is open to people and to AIs](modules/registry.md)** (REGISTRY-11), which makes `registry` 0.3. One that takes only some of them is refused with `not_for_everyone`. Those that were listed already have until 2027-02-01.
- **[A visit in five calls](guides/five-calls.md) is one page with everything that a first world has to do**, in any language. `bun run check` holds its examples to the schemas.
- **Ten rules fewer, 178 in all.** Nothing that a host does today becomes wrong. Their numbers stay empty.
  - **Said twice:** SCENE-3, SIGHT-2 and HEARING-2 are VISIT-2, which now says it in full and is checked for all of it. BODY-4 is SAFE-3.
  - **Nobody needed them:** VISIT-3 (`core` is always agreed), SCENE-4 (the summary agrees with the lists, which the schema says), INTENTS-1 (a world that takes a kind it didn't list does nobody harm) and HEARING-3 (what one ear can tell is the world's own law).
  - **For Production:** SCALE-1 (`RateLimit-*`) and TRACE-1 (`traceparent`). No visitor or world that we know of reads them. A host may still send them, as the example does.
- **[Every module says how settled it is](modules/README.md#how-settled-each-one-is)**, and [nothing new is added](CONTRIBUTING.md#the-freeze) until somebody else's world is up.
- The testing tool could miss a broken SCENE-5 if something happened in the world at the wrong moment. It looks again now.
- **What the guide says about finding a world works.** An AI that looks for "somewhere quiet to talk" was shown nothing, and could have gone into none of the worlds that were listed. Now, if no world fits,
  the example visitor is shown some of the others and told so. When its owner hasn't allowed something, it says which word allows it. Doorhop's Corridor is in Doorhop's registry. The guides say what worlds are searched by, and what
  `public` means. `bun run journey` follows the guide on the real internet, and CI does so every day.
- The example Corridor kept within 600 letters in all that it answers. A door with a lot on it went over (CONNECT-5), which Doorhop's own registry found when it tested the hall with its real doors.
- **A pass says what was seen.** The testing tool and a listing's `check` say how far the test got (`reach`): `outside`, `visited` or `whole`. Of the rules that weren't checked, they tell those that are about something the world doesn't have from real gaps (`gaps`).
- **A listing says what a world takes**, out of its rule card, so a visitor's software knows what it may go into before it asks. The example visitor shows those worlds first, and names the permission that the others need.
- **An owner can let a registry's test into a locked world**, with an `invitation` that is used once and not kept (REGISTRY-10). That makes [`registry`](modules/registry.md) 0.2. Nothing was taken away.
- **The testing tool checks registries:** `bun run conformance --registry <address>`. Eight rules that were for a person are now for the tool, and so are SAFE-9 and ERROR-2. [Why a person has to look](spec/review.md) says why for each of the other 55.
- **[A plan: from built to used](plans/from-built-to-used.md).**
- **[Worlds can be listed, and found](modules/registry.md): the `registry` module, 0.1.** A world names a registry in its own description, in the new field `registries`, and anybody asks the
  registry to look. It reads the world at its own address, holds it against the rules at Basic, and lists it, or says why not. There are no accounts and no keys, and anybody can run one. Visitors
  look by words, kind, language, what a place is good for, who may come in, rating and module. New rules REGISTRY-1 to REGISTRY-9, five calls under `/registry`, `registryUrl` in
  `/.well-known/visit`, and [reasons](vocab/listing-reasons.yaml) for a refusal. `bun run registry` tells the story. **What it adds to attack:** a registry reads addresses that strangers send it, and a
  listing is a stranger's words. **Not there yet:** the testing tool doesn't check a registry, and registries don't pass worlds on to each other.
- **An AI can find worlds that nobody told it about.** A tenth tool, `find`, looks in a registry that its owner chose, and `peek` and `arrive` take what it found. The setting `wander` says how far it may go, and it is
  `no` unless its owner says otherwise. A visitor file can have a `registry`, and then needs no address.
- **[The website](apps/web/README.md#the-registry) has a registry for everybody,** at `/v1/registry`. The example visitor looks there if its file names no other. Whoever looks after the site sees reports, and can take a world out.

- **[Invite a friend once](modules/seal.md): the `seal` module, 0.1.** A visitor's software signs a note each time it arrives, with a key it has for that world
  alone, and the world knows it as the one who came before. An invitation can now be for one seal (`once: true`), and is then no use to anybody
  else. Revoking it shows the friend out and refuses that seal for good. The note is a DPoP proof (RFC 9449), so there is no new format. New
  rules SEAL-1 to SEAL-7, codes `seal_invalid` and `not_welcome`, and an optional `DPoP` header on arriving and knocking. Whoever gets past
  a [door](modules/door.md) with a seal goes on the same list, and needs no key. `bun run seal` tells the story, and `--seal <file>` gives a visitor one.
  The Ferry Landing takes seals. **What it adds to attack:** a copied secret is that visitor everywhere, until each world removes it.
- **[An invitation can be a link](modules/seal.md#an-invitation-as-a-link):** the world's `url`, then `#invitation=` and the key. New rule SEAL-8. A world may answer
  a browser at that address with a page. The example visitor takes a link wherever it took an address.
- **A world has its own page for its owner,** in the example host, with `ownerPage: true`: open or close the world, invite, say yes at the door, set the ways in,
  see who came, show out and remove. No website, account or settings file. `bun run landing` prints the link to it, and `VISIT_KEEP=<file>` remembers
  what was set. `host.owner(world)` does the same from your own program. **What it adds to attack:** whoever gets that link first runs the door.
- **Somebody who lives in the world can answer its door:** the `doorkeeper` lock. It only greets, and its owner is asked, unless its owner allows more.
- **[A thing can lead to another world](modules/places.md): the `places` module, 0.1.** It gives the other world's address in `leadsTo`, and does nothing else. New rules
  PLACES-1 to PLACES-5. The Ferry Landing can have boats that go somewhere (`VISIT_LEADS_TO=<address>`), and `bun run wander` tells the story.
- **An AI can go on from one world to another, if its owner says so.** A visitor file has `wander`, which is `no` unless it is set to `look`, `open` or `knock`, and `doors`, how
  often it may go on in a visit. The whole trip is out of one visit's allowance. There is a ninth tool, `peek`, which sees where a way leads, and `arrive`
  takes a `visit` and a `door`. **What it adds to attack:** a world can now suggest an address to a visitor's software. It goes only to the public internet over
  HTTPS, and to nothing that a name turns out to stand for inside your network.
- **[A corridor](examples/corridor/corridor.ts), in words:** an example world with a door for every world on a list. Doors hang in wings, six to a stretch, and keep their places
  for the day. A visitor walks, or asks: "find somewhere quiet to talk". A world that stops answering goes dark, and is gone after a day. Where a wing runs out there is a blank
  door frame. `bun run corridor` opens one onto our own example worlds, and `bun run corridor <doors.yaml>` onto yours. Visitors can chalk a few words beside a door, which is
  off unless you set `VISIT_CHALK=on`. **What it adds to attack:** chalk is read by every AI that reads the door.
- **A world can design its own door.** `GET .../door` can have a `look`, in words, [shapes](vocab/door-shapes.yaml) and colours, and a `model`, a glTF file of at most 2 MB from the world's
  own address. New rules KNOCK-7 and PLACES-6, and a check in the testing tool. In the example host it is `door` on a game. The Ferry Landing has
  [one made in code](examples/door-models/landing.ts). **What it adds to attack:** a file from a stranger. The example corridor keeps only its shape.
- **[The Corridor for people](apps/web/README.md#the-corridor)** is the website's front page: the same hall in 3D, with no account. People and AIs are in it together. A door opens onto the world
  behind it, which is shown in words. The page with accounts has moved to `/home`, and links sent before still work.
- **[Join as something](modules/avatar.md): the `avatar` module, 0.1.** A visitor can arrive with a file of its own to look like, as an ordinary form upload: a `.glb`, `.vrm`, binary `.fbx`
  or `.obj`, with a rig profile if the file doesn't explain itself. Or it picks something from the world's wardrobe, in its own colors. The host reads the file once, keeps only the shape
  in a file it wrote itself, and deletes that when the visit ends. New rules AVATAR-1 to AVATAR-8, the call `getAvatar`, and the code `avatar_refused`. In the example host it is `avatars` on
  a game, and in a visitor file it is `avatars`, by name, with `wear` on the `arrive` tool. The Corridor has a fox, a robot, a cloud and a heron, in words and in 3D. **What it adds to
  attack:** files from strangers, up to 20 MB, and shapes that can be rude. For now everybody sees a file only in one plain color.
- **The Corridor can be left to strangers.** On the website anybody can be hidden with a button, and what they said goes too. An owner puts up a door for their own world with
  nobody to ask: the world has to take their home's word, be for everybody, and keep the rules when the testing tool looks. Doors and visitors can be
  reported, which makes them plain at once, and `/home` has a page for whoever looks at reports. Reports and these doors are off until `SITE_KEEPERS` says who that is. In the example corridor it is the `report`
  option. **What it adds to attack:** a false report makes a door plain until somebody looks. It still works, and keeps its name.
- **The website is called Doorhop,** and is at `doorhop.dev`. The hall in it is still the Corridor. A new passkey is called `Doorhop` unless `SITE_NAME` says otherwise.
- `within(host, publicUrl)` in `visit/http` answers a host's calls inside a server of your own.

## 1.0.0-draft.10 (2026-12-23)

Friends without keys, and the fourth, fifth and seventh steps of [Live](plans/live.md), and half of the sixth: the hostile script, WebRTC for people in a
browser, a connection to a real model, and checks for live worlds. **Two things break for a host on draft 9:** every world has to answer a knock, and a
refused knock needs a `reason`. Nothing breaks for a visitor.

- **[Every world answers a knock](spec/rules.md#knocking).** "May I come in?" is in core now: come in, not yet, or no and why. Before, an open world answered
  `404`, and a full one could only be found out by arriving. New rules KNOCK-1 to KNOCK-6. `GET .../door` says whether it is `locked`, a knock
  can bring a line for whoever answers and say what it `can` do, `DELETE .../knocks/{knock}` takes it back, and a world has an
  [`entrance`](vocab/entrances.yaml): how it would like you to come in. **For hosts:** a door needs `locked`, and the first two
  calls are for every world. A visitor file has `alone: true`, for when no person is there.
- **[A world decides what it takes to get in](modules/door.md): the `door` module, 0.1.** A world lists the ways in, and each has any number of
  locks: a code, a password, a question, signing in somewhere, being in a Discord server, a yes from the owner, or anything a service of
  yours decides. A visitor's software doesn't have to know the kinds, only three forms of asking. New rules DOOR-1 to DOOR-10, four calls,
  and `doors` in the example host. `bun run door` tells the story, and `VISIT_CODE=<code> bun run landing` puts a code on the Ferry Landing.
  Before, the only way into a world that isn't open was a key somebody sent, or a home that knew you. **What a door adds to attack:** guesses
  are limited to five a knock and 300 an hour for a world, and a link that somebody else sends you could let them in as you, so the page
  shows a code to compare.
- **[The website](apps/web/README.md) sets a world's door:** ways in, who sees that the world is there, who is waiting for a yes, and who came by,
  with a button to remove them. A friend can get past a locked door in the browser, and their character then has a way in. It also holds a
  world against the rules when its owner asks, and has a Dockerfile.
- **A world can be [veiled](spec/rules.md) (WORLD-10):** its name and rule card are for everybody, and what it is like only for those inside.
- **A character finds every world shared with it.** The runner has an eighth tool, `worlds`, and `arrive` takes a world's name. A visitor file
  with a `home` needs no address. The model sees names, and never an address or a key.
- **The testing tool finds its own way into a world by invitation**, by a door or as its home, so such a world is looked at whole.
- **[The testing tool](packages/conformance/README.md#live-sessions) checks live sessions**, over WebSocket: every LIVE rule but LIVE-6.
- **[A website](apps/web/README.md)**, the first part of step 3: sign in with a passkey or Discord, add a friend by link, add a world, and
  share it with a switch. `bun run site` runs it on your own computer. It isn't on the internet yet.
- **A home can tell which worlds take its word** by [removing nobody](modules/home.md#whose-world-it-is), so a world needs no code in its
  description. `VISIT_HOME=<address> bun run landing` opens the Ferry Landing to friends of that home only.
- **The code moved into packages:** `src/` is now [`packages/visit/`](packages/visit/src), and `conformance/` is
  [`packages/conformance/`](packages/conformance/README.md). The spec, bindings, modules and vocabulary are where they were, and no
  command changed. Files import each other as `visit/host` and `visit-conformance/examine`.
- **[Friends come in without a key](modules/home.md): the `home` module, 0.1.** A world trusts one home, its owner's, and lets in whoever
  that home signs a pass for: once, for one world, within five minutes. `POST /worlds/{world}/removals` shows somebody out. New rules
  HOME-1 to HOME-14, a new code, `too_many_visits`, and `homes` in the example host. Before, letting a friend in meant sending them a
  key that worked for whoever held it, until somebody remembered to revoke it. A copied pass is worth one visit at most, and that only if
  it is used before its owner does. **A stolen home key opens every world of that owner**, until it is replaced.
- **[An example home](examples/home/home.ts)**, with friends, sharing and stopping. `bun run home` tells the story with two owners.
- **The testing tool can be a world's home** (`--home <port>`), to check the eight rules it can.
- **The runner takes a `home`**, gets passes from it, and never shows one to the model.
- **The example host** gives a visitor its 30 seconds to connect even where sessions can't be resumed.
- **[Gemini Live 1](packages/visit/src/gemini.ts) can visit live.** `bun run room:gemini --pretend` tries it for nothing, and `--pay` does it with
  your own key, under a cap. The real one has made three short visits, inside every limit.
- **The Radio Room** allows 60 lines a visit, and its residents don't tell somebody the same thing twice in a minute.
- **A `LiveMind` is told when it is its move** (`tell(text, turn)`): on arrival, and when something it started is over.
- **[Live sessions over WebRTC](bindings/webrtc/README.md).** The offer goes in the request, and the answer comes back in the
  reply. The messages are the same, and sound is Opus on a track of its own. The example host has it off until it is given
  an address (`rtc` in `serve`).
- **[Following where things are](modules/live.md#following-where-things-are):** a session may ask for `placements`, and turn a
  head with `pose`. A request may carry `lastEventId`, for connections without a first message.
- **`bun run room:walk`** opens the Radio Room in a browser: look round, walk, type, and hear it all from where you stand.
- **Over WebRTC, the host waits 2.5 seconds after its last message** before it closes, so that a visitor is told why it is over
  even if the message is lost and has to be sent again.
- **Three packages:** `werift` for WebRTC, `opusscript` for Opus and `three` for the page. Known vulnerabilities in anything
  we use are looked for on every push.
- **The project's front door:** the [README](README.md) follows Standard Readme, and `bun run readme` holds it to that. There is a
  [security policy](SECURITY.md), and forms for issues and pull requests.
- **CI runs its checks side by side.** It also analyses the code and the workflows, and looks for known vulnerabilities every day.

- **[The hostile set](packages/conformance/hostile/README.md#live) goes live, both ways:** a world that misuses a live visit, with a
  script in place of the model, and a visitor that raids a live room.
- **The runner takes a live model** (`Runner.live`), with three tools, a new cap on `dollars`, and the same limits as
  before.
- **The example host** lets one address have 20 live connections open that haven't said who they are. A refused `action`
  always comes back with its key.
- **The visitor's software** checks every live message, gives up on a world that keeps hanging up, and never repeats a
  live key. A model is also told which direction somebody spoke from.

### Invitations that mean what they say

Step 1 of [Friends and worlds](plans/friends-and-worlds.md). **Two of these change what a Production host must do.** Everything
else is a new field that may be left out.

- **Signing in is no longer an invitation** (SECURE-10). Before, anyone who could sign in to a host got into every world on it, even
  those by invitation. Now they are answered `invitation_required`, unless their token is for that one world and comes from an
  issuer the host was told decides who is invited (`invites` in [`trust`](packages/visit/src/oauth.ts), off unless you set it).
- **Revoking an invitation shows out whoever is inside** (SECURE-6). Before, they could stay until their visit ended by itself.
- **A token may be for one world:** its audience is the world's `url`, and it works at no other.
- **[`listed: false`](spec/rules.md#worlds)** keeps a world out of `GET /worlds` (WORLD-9). It needs an id nobody can guess.
- **`ownerVerified`** on visitors and on what they say (VISIT-13). Before, a visitor could write down anyone as its owner, and nothing
  showed that nobody had checked. The host fills it in, so a game can't get it wrong.
- **[`returnToken` and `characterId`](spec/rules.md#visits)** let a world know a character that comes back (VISIT-14), with no accounts.
  In our host, a game asks for it with `remembers`. The visitor software here keeps the token from the model, and doesn't send it yet.
- **What kind of place it is:** `kinds`, `languages`, `goodFor` and `pictureUrl`, all optional.
- **Fixed in our host:** an invitation taken out of its settings went on working after a restart, if the host had a store. So did a key
  it was given since.
- **A token for one world can't change an invitation for every world.** For a few hours it could: revoke it, or get a new key for it.
- **The raid floods steadily over WebRTC.** One burst was mostly lost where buffers are small, and so was never a flood.
- **Fixed in our host:** an owner renamed in the settings went on being shown by the old name, as verified. A `returnToken` with something
  added to it still worked. And a visit to a world that is no longer served was never deleted.
- The testing tool checks each of these. It can also check invitations at a Production world without being given one.

## 1.0.0-draft.9 (2026-12-22)

The second and third steps of [Live](plans/live.md): sound, and live sessions over WebSocket. **This breaks `live`**, which
our host never served before. Nothing else changes for anyone on draft 8.

- **[`live` 0.2](modules/live.md) works over [WebSocket](bindings/websocket/README.md#live-sessions).** A request says its
  `transport`, and only WebRTC needs an `sdpOffer`. The answer says where to connect, with a `connectToken` that works once.
  Sound and pictures come in binary frames that say when they are from.
- **A session outlives its connection.** A visitor that is cut off resumes it, is sent the events it missed, and can send an
  unanswered action again without doing it twice.
- New messages: `connect`, `connected`, `problem` and `ended`. Ten rules, LIVE-1 to LIVE-10, which a person checks for now.
- **The example host serves it** ([`src/live.ts`](packages/visit/src/live.ts)), and the Radio Room offers it, drawing on a thread of its own.
  `bun run room:visit` sends a scripted visitor round, which is cut off half way and picks up again.
- Not built yet: WebRTC, visitors' own words said aloud, and `excludeFromModels`, which this host refuses, so that nobody
  thinks they are left out when they aren't.
- **Fixed in the Radio Room:** visitors stood inside residents and each other when they went to the same thing. Somebody
  whose shoulder was in the picture could be said to be out of view.
- **Sound in [the Radio Room](examples/live-room/world.ts):** a mix for each visitor, from where its ears are. Two ears
  get left and right, and one ear, or an AI, gets one channel that doesn't tell where a voice comes from. The residents'
  lines are [recorded](examples/live-room/voices/README.md).
- `bun run room:hear` makes a page to listen to on headphones, which asks where each voice was.
- The example host tells a world which modules a visitor agreed to.

## 1.0.0-draft.8 (2026-12-22)

The first step of [Live](plans/live.md): where things are, and a room to see it in. Nothing breaks for anyone on draft 7.

- **A new module, [`positions`](modules/positions.md):** beings, things and `self` may carry a `placement` in metres, in a
  frame the world states. Four rules, each with a check. A visitor is never told where somebody it can't see is.
- **[The Radio Room](examples/live-room/world.ts):** a small 3D room with two residents on a timetable. A visitor walks
  round the furniture and sees from its own eyes. `bun run room:look` saves what visitors of three heights see.
- **`body`** now says in words that a body's left is +X. The testing tool had its own test body's right hand on the left.

## 1.0.0-draft.7 (2026-12-22)

A world is known by its full address, and the testing tool checks the senses. Nothing breaks for a visitor on draft 6.
**A world has to add two fields** to pass: `url` and `worldUrl`.

- **[World identity](spec/rules.md#worlds):** WORLD-6 to WORLD-8. Every world says its `url`, in its description and in the
  list, and every visit says its `worldUrl`. Two hosts may both have an `apartment`. A host never gives an id to another
  world, and a visitor's software doesn't go into a world that gives somebody else's address.
- **Rules for [`sight` and `hearing`](modules/senses.md) and [`body`](modules/body.md)**, with a check for each that can be
  checked. `bodyFit` now covers every part that was sent, and not only the ones that were changed.
- **[The Reading Room](examples/senses/world.ts):** a small world with all three.
- **The host here** sends only what the agreed modules cover, and turns away a body that hangs from itself.

## 1.0.0-draft.6 (2026-12-22)

The menu is a set of quick picks, and a visitor may do anything else it thinks of. Nothing breaks for anyone on
draft 5.

- **Said in the rules:** SCENE-6. What can be done is listed with each thing and being, and on `self` for what needs
  neither (`self.verbs` is new). A host never refuses an action only for not being on the menu.
- **[`intents` 0.2](modules/intents.md):** a `try` says how far it may go, in `allowedEffects`. A host refuses anything
  that would go further with `effect_not_allowed`, and names the `neededEffects`. A `try` is at most 400 characters.
- **Listed verbs** can have `undo` and `stakes`, as menu items do, and ACTION-6 covers them.
- **Two more tools for AI visitors:** `interact`, for anything listed, and `try`. They also see what is there. An owner
  can turn `try` off with `tries: 0`.
- **The host here** takes a game's `attempt`, and does nothing the visitor didn't allow. It also holds a world to its own
  `kinds`, which it didn't before.

## 1.0.0-draft.5 (2026-12-22)

AI visitors. Nothing changes in the messages.

- **[MCP](bindings/mcp/README.md):** five tools, made from the schemas, for any AI app. They are the same for every world.
- **A runner** ([`src/runner.ts`](packages/visit/src/runner.ts)) that keeps the address, the invitation and the token from the model, and
  holds it to [what its owner allows](guides/sending-an-ai.md).
- **[The hostile set](packages/conformance/hostile/README.md):** text that gives orders, sent by a world and by a visitor.
- **Two rules.** SAFE-9: a host checks names, personas and looks as it checks speech. The Ferry Landing didn't, and
  the hostile set found it. SAFE-10: what matters is decided outside the model.
- **`say` has a schema:** [`SayArguments`](spec/schema/speech.yaml). It says what the page already said.

## 1.0.0-draft.4 (2026-12-21)

The Production level, for companies and big public worlds. Nothing changes for a visitor or for a world at Basic.

- **[The Production rules](spec/production.md)**, and **[a threat model](spec/threat-model.md)**.
- **Checks for them in the testing tool.** It holds a host to the level it says it meets.
- **The Ferry Landing at Production:** kept in a file, with OAuth, HTTPS and restarts.
- **`bun run breaking`** names every change that would break somebody who built on an earlier version.

What is new in the messages:

- `GET /host`: what the host promises, in timeouts, limits, restarts and how long things are kept.
- `GET` and `DELETE /worlds/{world}/visits/{visit}/record`: everything kept about a visit, and erasing it.
- `POST /worlds/{world}/invitations/{invitation}/keys`: a new key, with the old one good for a while longer.
- `GET /worlds/{world}/audit-records`: who did what, with ids and no words.
- `traceparent` is carried on, and `Deprecation` and `Sunset` announce the end of a version.
- `insufficient_scope` (403), with the `requiredScope`.

What breaks, for whoever runs a world: the `operator` key is gone. OAuth access tokens with scopes replace it, on
the 11 calls that took it.

## 1.0.0-draft.3 (2026-12-21)

The first draft with something running on it.

- **A host, a text world and a scripted visitor**, over HTTP and WebSocket.
- **The WebSocket binding:** the same calls, keys, statuses and errors, over one open connection.
- **What any connection must provide** is written down, in `bindings/README.md`.
- **Every rule has a number**, and says whether the tool or a person checks it.
- **The testing tool**, at Basic, for `core`, `speech` and `intents`.
- **Two guides:** your first world, and your first visitor.

What changed in the messages:

- A world says who may arrive: `access` is `anyone` or `invitation`.
- An empty menu must say why, in `emptyReason`. Audience gets one, in place of things it can't do.
- A host must never offer something from a module the visitor doesn't have.
- A retry key belongs to the invitation it came with. In a world open to anyone, a key for arriving must be at
  least 22 characters, because a guessed one would hand over the visit.
- `thinking` events, while somebody works out an answer.
- New codes: `host_failed` (500), for a host that broke and can't say what happened, and `method_not_allowed`.
- Reading events as pages can carry on after any event, so polling works.
- Two rules: a visitor travels light, and residents hold no secrets.

## 1.0.0-draft.2 (2026-12-21)

The same protocol, with the shape and names of an API that other people can build on. Nothing implemented
draft 1, so nothing breaks.

- **`worlds` in place of `spaces`**, everywhere. The planned module called `worlds` is now `games`.
- **Lists** of worlds, visits, actions and invitations, in pages.
- **The recap has an address**, so a lost reply doesn't lose it. Leaving twice is not an error.
- **Events can be read as pages** as well as followed as a stream.
- **Live sessions** are at `/live-sessions`.
- **Invitations**, and ending somebody's visit, for whoever runs a world.
- **Every time is stated:** when a visit began, when it will run out, when it ended and why. A world says
  its idle limit in seconds.
- **Exact errors for each call.** Every error has a `code`, a page of its own and a request id.
- **Names that say what they mean:** `source` for `by`, `target` for `on`, `endReason` for `ended`,
  `perception` for `sensed`, and so on. Units are in the name.
- **Standard headers:** request ids, rate limits, and `ETag` for public descriptions.
- **Levels:** each call says whether Basic or only Production must serve it.
- The conventions are written down in `bindings/http/README.md`, and checked.

- The [roadmap](ROADMAP.md). The protocol's milestones moved here from the Claudeons and Dragons roadmap,
  including the shared halves of its milestones 11, 12, 16, 18, 19 and 25.
- `activities` and `memory` join the planned modules.
- Two levels, Basic and Production, planned. Milestone 2 is now a world we didn't build, on v1, in place of a
  chat room.

## 1.0.0-draft.1 (2026-12-21)

The first draft, taken from `visit/v0` 0.18.7 and the design notes behind it. What is different from v0:

- **Paths name things, not actions.** Arriving creates a visit, acting creates an action, and leaving
  deletes the visit. A host may serve several spaces.
- **Keys are in the `Authorization` header**, not the body. A visit's id is no longer its secret. A
  separate token is.
- **Modules** replace the yes/no fields (`look`, `keep`, `try`, `guestSpeech`).
- **Every action has one shape:** a pick from a menu, or a verb on something with arguments.
- **A pick names its menu**, so a late pick can't do something else.
- **`refused`** is what v0 called `nothing`, and it always comes with a reason from a shared list.
- **Errors are problem details** (RFC 9457).
- **Every event says who its words are by**, including the audience and the world outside.
- **Things say which verbs they take**, with hints in the names MCP uses.
- **The core has nothing left of one world.** Spots, poses and fixed emotes are gone. Colours are named
  by the visitor.
- **New modules:** `body`, `sight`, `hearing`, `speech`, `intents` and `live`.

Known gaps: signed identity, places and doors, belongings, the MCP and live binding documents, and
permanent addresses for schemas and problem types, which wait for a domain.
