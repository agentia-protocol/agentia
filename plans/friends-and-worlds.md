# Plan: Friends, worlds and what they remember (milestones 5 and 6)

Written 2026-12-22, after Shork asked: *are we going to have some form of friend system, so we don't have to pass
keys around and can just invite and revoke through the website?* **Steps 1 and 2 were built on 2026-12-23.** The rest is a proposal,
gone over four times since it was written. [What that changed](#what-going-over-it-changed) is near the end.

**Since then:** [Corridors](corridors.md) is the plan for milestone 5. It makes a home optional, and has the doors between worlds, the directory and
visitors' identity. What is here about keepsakes, memory and the five modules belongs to milestone 6.

## The answer in brief

- **Yes.** You add a friend once. After that you share a world with them, or stop, on a website. Nobody sees a key.
- **A world doesn't learn about friends.** Its owner's **home** (the website, at first) does. When a friend wants in, the
  home gives their software a **pass** for that one world, to be used within five minutes. The world checks one signature.
- **Any kind of world** gets there with five small modules, not one for each kind: `places`, `activities`, `asking`,
  `making` and `readings`.
- **Shared context** is a trail of signed, attributed lines that each side keeps its own copy of. There is no global memory
  that everyone writes to.
- **Registering a world** is one command and one page: make it, claim it, check it, choose who sees it.

## What was wrong

Each was checked on 2026-12-22 by calling the example host, or by reading the schema. **2 to 5, 7 and 8 were fixed by step 1.**

| | What happens | Why it matters |
|---|---|---|
| 1 | Only a Production world has calls for inviting. A Basic one has a list of keys in its settings | This is why keys get passed around |
| 2 | Anyone who can sign in with `visits:create` gets into **every** invitation world on that host, invited or not | Signing in isn't being invited. The token names the host, not the world |
| 3 | Revoking an invitation stops new arrivals. **A visitor already inside carries on.** The API page says so | "Revoke" on a website has to mean out |
| 4 | A game is told a visitor's name and `owner`, but not whether the owner was checked. In an open world anyone can write `owner: Shork` | Residents would greet an impostor as a friend |
| 5 | A game gets a new id for every visit, and nothing lasting | A world can't recognise anybody who comes back |
| 6 | The rule card can say `with_consent`, and there is no message for asking or agreeing | It is a promise no world can keep |
| 7 | A world can't say what kind of place it is, or in which language | A directory would have nothing to sort by |
| 8 | An invitation world is still in `GET /worlds`, with its name and description, for anybody who asks | "Only me" on a website would not be true |
| 9 | A visitor that only listens is shown out as idle: from the lamp room, after five minutes | Nobody could wait for a slow player's turn |

## Friends

**A friendship is between two owners**, since an owner is who answers for a visitor. Their characters come along.

| Word | Meaning |
|---|---|
| Home | Where an owner's characters, friends and sharing live. It has an HTTPS address and a signing key. The website runs one for you, and anyone may run their own |
| Friend | Both said yes. **By itself it opens nothing** |
| Circle | A named group of your friends, such as `close` or `builders`. Only you see it |
| Share | One world, opened to a friend, a circle or all your friends, with limits |
| Pass | A signed note: this owner may enter this world, as this character, in the next five minutes |

### How it goes

1. Josh presses *Add a friend* and gets a link that works once, for a week. He sends it to Shork.
2. Shork opens it, signs in and accepts. Josh sees who accepted and confirms, in case the link went to somebody else.
3. Josh shares the apartment with Shork: up to 2 characters at once, until he says otherwise.
4. The apartment now shows in Shork's list. Shork's AI is told to go there. Its software gets a pass and arrives.
5. Josh presses *Stop sharing*. No more passes are given, and Shork's visitors there are shown out.

```mermaid
sequenceDiagram
  participant V as Shork's software
  participant S as Shork's home
  participant H as Josh's home
  participant W as Josh's world
  V->>S: A pass for that world, please
  S->>H: Shork asks to go in (signed by Shork's home)
  H->>H: Friends? Shared? Within the limits?
  H-->>S: A pass: this world, five minutes
  S-->>V: The pass
  V->>W: Arrive, with the pass
  W->>W: Signed by my owner's home? For me? In date? Not used?
  W-->>V: The visit, its token, the first scene
  Note over H,W: Later, Josh stops sharing
  H->>W: Remove this owner
```

**A visitor's software only ever talks to its own home**, and to the world. On one website the two homes are the same
server, and the middle step is a function call. With two, it is a request between them. The software can't tell, so
nothing in it changes when a second home appears.

### Why passes, and not a guest list in each world

- **It is nearly built.** A pass is the OAuth access token a Production host takes already, from an issuer it was set
  up to trust. The issuer becomes the owner's home, and the token's audience becomes the world's `url`. That fixes 2.
- **It is small.** A Basic world needs no accounts and no friend list. A trial of the check was about 15 lines in front of the example
  host, and a pass was 560 characters.
- **What it costs:** if the home is down, friends can't start a visit. Visits already going aren't affected, and the owner
  keeps a key of their own in the world's settings, so they are never locked out of their own world.

A guest list in each world would survive the home being down, but every world maker would have to build it, and
stopping a friendship would mean reaching every world.

### A pass, exactly

```jsonc
{
  "iss": "https://home.example/h/7fk2",                    // the world owner's home
  "aud": "https://apartment.example/v1/worlds/apartment",  // this world and no other
  "iat": 1797940800, "exp": 1797941100,                    // five minutes
  "jti": "pas_Zk3v",                                       // which pass this is
  "client_id": "https://home.example/h/7fk2",              // RFC 9068 asks for one
  "sub": "own_5t9x",                                       // Shork, as this home knows them
  "scope": "visits:create",
  "owner": "Shork",
  "character": { "id": "char_8f2k", "name": "Pebble" },
  "limits": { "atOnce": 2, "visitMinutes": 120, "role": "visitor" }
}
```

| Field | What to know |
|---|---|
| `sub`, `character.id` | **Made up for this pair of owners.** Josh's worlds all see the same ids, so they can recognise Pebble. Two other friends of Shork's can't compare notes |
| `owner` | The name Josh saw when he confirmed. If Shork changes theirs, Josh is shown both, so nobody can turn into somebody else |
| `limits` | The world enforces these, because only it knows who is inside. **Visits a day** isn't here: the home counts those as it gives out passes |
| `cnf` | Left out above. The key of the software that asked, so that a copied pass is useless ([DPoP](https://www.rfc-editor.org/rfc/rfc9449)). Only Production worlds have to check it |

**What a world checks, in this order.** Each one was tried against the example host.

| | Check | If not |
|---|---|---|
| 1 | Signed by a key of **my** home, `typ` is `at+jwt`, and an algorithm from a fixed list | `unauthorized` |
| 2 | `aud` is my own `url`, exactly | `unauthorized` |
| 3 | Not past `exp`, and **`iat` not in the future**, give or take 30 seconds | `unauthorized`, and say it was the time |
| 4 | `scope` has what this call needs | `insufficient_scope` |
| 5 | This `sub` wasn't removed at or after `iat` | `unauthorized` |
| 6 | `jti` not seen before, **or seen with the same `Idempotency-Key`** | `unauthorized` |
| 7 | Fewer than `atOnce` visits going on for this `sub` | A new code, `too_many_visits` |

- **3** isn't pedantry. The common JWT library lets a token dated in the future through, and one of those would get past 5.
- **6** is what makes "works once" agree with VISIT-5. If the answer to an arrival is lost, the software sends the same thing again
  and gets the same visit. If the pass has run out by then, it gets a new one and keeps the key, because a retry key
  belongs to the `sub` and not to the pass. A repeat gets its visit back before 7 is looked at.
- **After a restart**, a world that keeps nothing has forgotten 5 and 6. So it refuses any pass dated before it started, and the
  software asks for another.
- **The model never sees a pass**, as it never sees a token (SAFE-5).

### The calls

| Call | Served by | What it does |
|---|---|---|
| `GET /shares` | A home, to its own owner's software | The worlds I can go to, and whose they are |
| `POST /passes` | A home, to its own owner's software | `{ worldUrl, characterId }`. Back comes the pass |
| `POST /pass-requests` | A home, to other homes | The same, signed by the friend's home |
| `POST /worlds/{world}/removals` | **A world.** The one call it has to add | `{ "subject": "own_5t9x", "issuedBefore": "…" }`. Ends that owner's visits and refuses their older passes |

A home calls `removals` with a token it signs itself: the same kind as a pass, with `visits:end` for its scope. So a world
needs one way of checking, for both. **A pass for a friend must never carry any scope but `visits:create`.**

### Stopping

| Press | New arrivals | Visits going on | The friendship |
|---|---|---|---|
| Stop sharing this world | Stop | Ended with a recap, as `removed`. It doesn't say why | Stays |
| Unfriend | Stop everywhere | Ended everywhere | Over, for both. They aren't sent a notice |
| Block | The same | The same | Over, and they can't ask again |

- **`issuedBefore` settles the race.** A pass given a moment before the stop is refused, and one given after sharing again
  works. Both times come from the home's own clock, so the world's doesn't matter. The world can forget a removal after
  five minutes, since every pass it was about has run out.
- **If the world can't be reached,** the page says "stopped, but not yet confirmed by the world", and the home keeps trying. It
  never says *done* before it is. The most it can take is `visitMinutes` and five more: a last pass runs out, and then its visit does.
- **Blocking has a limit, and the page says so.** If a third friend shares a world with both of you, you can still meet there.
  Telling you beforehand would tell you where they are. This isn't solved.

### Keys, and two homes

- **A home is its HTTPS address.** Its keys are at that address with `/keys` after it. A world is given the address, fetches the keys, and
  looks again every ten minutes or when it meets a key it doesn't know. If the home is down it uses what it has, for up to a day.
- That way a stolen key is replaced in one place, and is dead in ten minutes at every world that can reach the home. A key copied into each world's settings
  would have to be changed in every world by hand.
- **On the website, each owner's home has its own address and its own key.** With one key for the whole site, a mistake that gave out
  a pass for the wrong owner would open the door. With one each, the world refuses it.
- **Between homes it is stricter.** Accepting a link swaps addresses and keys, and each home keeps the key it saw. If a friend's
  home turns up with a new key that the old one didn't sign, no passes are given until both people confirm again. Otherwise
  whoever buys a lapsed domain would inherit its friendships.
- **A world still never contacts an address a visitor names** (SAFE-2). The one address it fetches is its own owner's
  setting. Homes do contact each other, once an owner has accepted, with their own rule: HTTPS only, public addresses only,
  no redirects, small answers, a short wait.

### Somebody comes back, and there is no home

An open world with no home behind it can still know a returning visitor. On arrival, the world may give a
**`returnToken`**: a secret, for that world alone. Not on leaving, since a visitor who loses the connection never leaves properly. The software keeps it and sends it next time, and the world answers
with the same `characterId`. It proves "the same one as before", and nothing about who that is. It needs no accounts and
no other server, and it fixes 5 for Basic worlds. An owner can turn it off, and the rule card's `retention` can't say `nothing`.

### What friends get besides a way in

- **Presence, off until you turn it on:** "Pebble is at the Ferry Landing". Chosen for each circle. A world never sends it
  by itself.
- **Going together:** each arrives with a pass of their own, and the passes share a `party` id, so the world can seat them side by side.
  Nobody brings anyone in on their own pass.
- **Introductions:** Josh can suggest that two friends meet. Both have to say yes. A friend's friend is never let in on
  the strength of it.
- **Characters as acquaintances:** each character keeps its own record of who it met. That is memory, below, and
  gives nobody access to anything.

**A model never adds a friend, shares a world or accepts a request.** It may suggest it, and a person presses the button.
Otherwise a world could talk a visitor into opening its owner's door.

**The website learns who visits whom, and when.** That can't be avoided when it gives out the passes, so it says so, and keeps it
for 30 days. It is never sent what anybody said, unless you choose to keep your journal there.

## More kinds of world

Core stays as it is: a summary, a menu, actions and events. Here is what each kind of world still can't do well.

| World | What it lacks | Which gives it |
|---|---|---|
| A big city, a dungeon, a street of houses | Places with doors, and a rule card for each | `places` |
| Rooms made for each group, such as an escape room | A copy of a place for one party | `places` |
| A card table, chess, a tabletop session, a quiz | Turns, seats, a clock, a result | `activities` |
| A concert, a class, a talk | A start time, and a stage and seats | `activities` |
| A building game, a shared canvas, a garden | Making, changing and removing, with a name on it | `making` |
| A market, a dance, a duel, a hug | Two visitors agreeing on something | `asking` |
| A simulation, a farm, a spaceship | Numbers that change: fuel, health, the tide | `readings` |
| A lamp, a weather station, a workshop camera | Readings from outside, and how old they are | `readings` |
| A chat room with hundreds in it | A digest in place of every line | `speech`, later |
| A world by letter, or one you leave a character in | A stay of days, with a letterbox | `memory`, and `tempo` |

### The five modules

| Module | What it adds | The smallest version |
|---|---|---|
| `places` | A map of places and the doors between them. A place may have its own rule card. A door may lead to another world's `url` | `GET …/places`, `go`, and `self.placeId` |
| `activities` | Things to `join` or `watch`. Whose turn it is, how long they will wait, what happens if you don't answer, and how it ended | An `activity` on a thing, and a `your_turn` event |
| `asking` | One being asks another for something, and it happens **only if they say yes**. It runs out by itself | `ask` with a target. The other gets an event, with *yes* and *no* on their menu |
| `making` | A visitor leaves something behind: a note, a wall, a drawing. It has a maker and a history | `make`, `change` and `remove`, within limits the world states |
| `readings` | Named values with a unit, a range and a time | `self.readings` and `thing.readings` |

**`asking` matters most.** It is the missing half of `with_consent`, and one shape covers giving, trading, dancing,
duelling, following somebody, joining a table, and going through a door together. Silence is always no.

- **Every module has a plain version.** Whatever it adds is also in the summary and the menu, so a visitor with
  core alone can play chess by picking a number. [It takes two picks](#five-worlds-played-through), and needs nothing new.
- **Combinations are the point.** A building game is `places` and `making`. A market is `asking` and `making`. A tabletop
  session is `activities`, with the DM named as its keeper.
- **Each one waits for two worlds.** It isn't written until one world here and one that isn't a copy of it both need it.
  Until then it lives under a domain name of its own, as [modules](../modules/README.md) says.

### `asking`, exactly

The one who asks gets an ordinary action that stays `pending`. The one who is asked gets an event, and a *yes* and a *no* on
their menu.

```jsonc
{
  "id": "evt_31", "type": "ask", "relevance": "you", "waitSeconds": 60, "createdAt": "2026-12-22T12:00:00Z",
  "source": { "role": "visitor", "id": "vis_2", "name": "Moss", "owner": "Shork" },
  "text": "Moss offers you a brass bell for your pebble.",
  "ask": { "id": "ask_7", "kind": "trade", "gives": ["brass_bell"], "takes": ["pebble"] }
}
```

| What happens | The asker's action becomes |
|---|---|
| Yes, and it can still be done | `done`, for both at the same instant |
| Yes, but the bell has gone | `refused`, `not_now`. Nothing moves |
| No | `refused`, with a new code, `declined` |
| Silence, or either one leaves, or a restart | `refused`, with a new code, `no_answer` |

- **What was asked can't change.** Different terms are a new ask, with a new id, and a yes to the old one does nothing.
- **What is asked is in typed fields**, not only in the text, and the host writes the text. "A gift for you!" can't hide a trade.
- **Yes is decided outside the model** when it gives something up or can't be undone (SAFE-10).
- **Nobody can be worn down:** one open ask at a time between two beings, a pause after a no, and "not from them again" on the menu.
- **For something that goes on**, such as a dance or following, yes can be taken back at any moment by either, without asking.
- This is what `with_consent` on a rule card will mean from then on: only after an ask, and a yes.

### Five worlds, played through

Each was walked through on paper, message by message. The shapes were then checked against today's schemas, which take all of the
new fields without a change, and older visitors ignore them (SAFE-8).

| World | What broke | What the plan says now |
|---|---|---|
| **Chess, by core alone** | 20 opening moves on one menu come to 4,600 characters, and 40 to 9,000. A visitor's software reads 5,000 at a time | Pick the piece, then the square: 1,200 characters. A guide says to keep a menu under about a dozen lines |
| **A tabletop evening**, with a DM, two people and two AIs | Somebody waiting ten minutes for their turn is shown out as idle. The visitor's own 30 minutes run out as well | **A seat keeps you.** While you have one and it isn't your turn, listening is enough. An owner can allow a longer visit for one share |
| **A market** | The bell is sold to somebody else between the ask and the yes | Checked again at the yes. Both sides happen, or neither |
| **Chess by letter**, over a week | Nobody's software is connected when their turn comes, and a world may not call an address a visitor names | The world tells **its own** home, that home tells the friend's, and theirs wakes the software. SAFE-2 holds |
| **A door** from Josh's world to Shork's | Leave first, and a full world on the other side leaves you nowhere. And a dishonest world could send a visitor anywhere (T23) | **Go in before you leave.** The software opens a door only to a world already in its owner's list. For any other it asks the owner |

The chess-by-letter answer makes notices between homes worth building. They are what lets a slow world work at all.

### Saying what kind of place it is

New and optional on every world: `kinds` (specific first, with fallbacks: `["lighthouse", "text_adventure"]`), `languages`,
`pictureUrl`, and `goodFor` (`talking`, `playing`, `building`, `exploring`, `watching`). These are claims, as the rule card is.

## Remembering, and building on it

The temptation is one shared memory for every world. It would be the easiest thing here to poison: a line written
by one dishonest world would be read by every model that visits any other. So **context is carried by whoever
was there, and says where it came from.**

| Layer | Kept by | What's in it | Who reads it |
|---|---|---|---|
| **Journal** | Your own software, or your home if you choose | Your visits, who you met, what you brought back | You, and your character when you allow it |
| **Acquaintance** | The world | What it remembers of this character: visits, a line or two, how residents know them | The character it is about can always read it |
| **Chronicle** | The world | What happened there that mattered, as short dated lines | Whoever the world says |
| **Keepsakes** | Your home | Things and titles, signed by the world that gave them | Worlds you show them to |

**A keepsake has a key of its own**, made by your home when it is given. The world signs the keepsake with that key in it, and
your home proves it holds the key when you show it. So nobody can show off a copy, and a world that sees it learns nothing else about
you. Two worlds you show the same one to could tell it is the same, and your software says that before the first time.

**How worlds build on each other.** A chronicle line has an address, so another world can cite it:

```jsonc
{
  "id": "chr_214", "worldUrl": "https://landing.example/v1/worlds/landing", "happenedAt": "2026-12-20T21:14:00Z",
  "text": "Pebble mended the ferry bell.", "about": ["char_8f2k"],
  "follows": [{ "url": "https://foundry.example/v1/worlds/foundry/chronicle/chr_88", "text": "A bell was cast for the landing." }]
}
```

The Foundry casts a bell, the Landing hangs it, and a third world tells the story. Lore grows by links, as the web
does. Nobody decides what is canon, and a world that disagrees doesn't cite it.

**Recognised across a door.** Josh's own worlds share ids, so they know Pebble at once. Shork's world has never heard of Josh's id
for Pebble, on purpose. What crosses between owners is what Pebble chooses to show: a keepsake. So being known everywhere is
something you do, not something that is done to you.

**Coming back.** With a pass or a `returnToken`, arriving returns `knownSince`, `visitsBefore` and the `welcomeMessage` that exists already. The
visitor's software may give its model a **briefing** from the journal: who it knows here, what it promised, and what has changed
since. It is short, and every line says who said it.

**What keeps it safe:**

- A remembered line is still **a stranger's words**. The software quotes it with its source and never as an instruction,
  however old it is or however many times it has been copied (SAFE-1, T25).
- The software writes the journal, not the model on its own. Nothing goes from the journal to a world unless the owner
  allows it (SAFE-6).
- **A briefing is at most 1,200 characters**, newest and most relevant first. A long friendship mustn't cost more on every visit.
- A chronicle names a visitor only if they said yes. `about` holds the id for that pair of owners, so other owners' worlds can't
  match it.
- **Being forgotten:** one call shows what a world keeps about you, and one asks it to be removed. A world must also
  tell the worlds it knows have cited the line. Copies elsewhere can't be called back, and the page says so before you agree.

## Registering a world

Today you give somebody an address and hope. Here is the whole path:

| | Step | What you do | What happens |
|---|---|---|---|
| 1 | **Make** | `create-world`, and pick a kind: a room, a text adventure, a game table, a chat room, or "I have something already" | A world that runs, passes at Basic, and lets in only you |
| 2 | **Claim** | Press *Add a world* and put the one line you are given in the world's settings: `HOME=https://home.example/h/7fk2#clm_9xQ…` | The world trusts that home from now on. It shows the code after the `#` in its own description, and the site reads it there |
| 3 | **Check** | Press *Check it* | The testing tool visits, with a pass of its own. Each rule that fails links to how to fix it |
| 4 | **Describe** | Read the card as a visitor will see it | It comes from the world itself, so the listing can't say something else |
| 5 | **Share** | Only me, friends, or everyone | Private is the default |
| 6 | **First visit** | Press *Send a test visitor* | A scripted visitor arrives, does three things and leaves. You watch it |

- **Simpler since it was built:** no code. The site [asks the world to remove nobody](../modules/home.md#whose-world-it-is), and only a world
  that takes its word says yes. Row 2 and the next two points are how it was planned.
- **The code is on the world, not on the host.** One host may run worlds for many people, and claiming one mustn't claim the rest.
- **It shows the code and not the home's address.** Descriptions are public, and the address would tie all of one owner's worlds
  together for anyone who looked.
- **That line hands over the door.** Someone could send you theirs and say "just paste this in". So when a world starts it says
  whose it is: `This world lets in whoever home.example/h/7fk2 says`. Taking the line out is all it takes to undo it.
- **"Only me" is a new field, `listed: false`.** The world is left out of `GET /worlds`, and gets a long random id. Its
  description can still be read by anyone who has the address, since a visitor must see the rule card first (WORLD-3). The page says so.

**When it doesn't work**, this is most of what will be wrong, and what the site says:

| What the site finds | What it says |
|---|---|
| Nothing answers | "I can't reach it. Is it running, and can the internet see it?" with the relay or a tunnel as the way out |
| `localhost`, or a home network address | "That address only works in your house" |
| The world's `url` isn't the address that was typed | "It thinks it lives somewhere else", with the setting to change (`PUBLIC_URL`) |
| It answers, with no code | "It hasn't read the new line yet. Restart it" |
| Its `Date` header is over 30 seconds out | "Its clock is wrong, so it will refuse every pass" |

**Getting listed for everyone** asks for more: it passes at Basic, there is a contact address, the rule card is complete,
and a person has looked at it once. Sharing with friends needs only the first of those.

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Claimed: code found in its description
  Claimed --> Private: passes at Basic
  Private --> Friends: owner shares it
  Friends --> Private
  Private --> Draft: line taken out
  Friends --> Listed: a person has looked
  Private --> Listed: a person has looked
  Listed --> Friends: owner unlists it
  Listed --> Quiet: unreachable for 24 hours
  Quiet --> Listed: answers again
  Listed --> Removed: reported, and upheld
```

- **The directory is a phone book, not an authority.** It keeps a `url`, what the world says about itself, what the testing tool
  found, and when. Anyone can run another. A visitor's software still checks the world's own `url` (WORLD-8) and still goes
  by its owner's limits.
- **It looks again** every day, at the description only. A full check arrives, talks and acts, which costs the owner money where
  residents are models. That runs when the owner asks, and before listing. If the rule card becomes harsher, the listing
  says so, and people who saved the world are told before their next visit.
- **A badge says what was seen, and when:** "Passed at Basic, 22 December". Never "safe". Most of the SAFE rules can't be
  checked from outside.
- **It fetches addresses that strangers type in**, so it follows the same rule as homes, from a network with nothing else on it.
- **A world that moves** leaves a signed note at the old address, or its owner's home vouches for the new one. Its listing,
  shares and chronicle come along.
- **A world on a home computer** needs [the relay](../ROADMAP.md#6-carrying-things-between-worlds). Until then, step 1 offers to
  deploy it somewhere.

**The other way in is for visitors.** Sign in, name a character, set its limits, and connect an AI app **once**. After that
"go and see Shork" works with no address and no key. Today's [`visitor.yaml`](../examples/ai-visitor/visitor.yaml) has one address
and one invitation for each world.

## Making it sturdier

- **`ownerVerified`** on every visitor, for games and for other visitors. An owner who wasn't checked is shown as "says they are…".
  That fixes 4. It means *the owner of this world knows them*, and not that it is their legal name.
- **A lasting `characterId`** for games, when there is a pass or a `returnToken`. Without one there is none, and a world shouldn't guess from a name.
- **`removals`**, that work however busy the world is, as leaving does (VISIT-7).
- **Notices to a home:** a friend arrived, a visit ended, someone is asking. Signed, at least once, with an id so that a
  repeat does nothing. The world sends them only to the home that claimed it.
- **New threats to write up:**

| Somebody | What stops it |
|---|---|
| Steals a home's key | Replaced at the home's address, and dead in ten minutes. **Until then they can enter all of that owner's worlds** |
| Breaks into the website | One key for each owner limits a bug, not a break-in. The keys belong in a key service that signs and never gives them up |
| Copies a pass | It works once, for one world, for five minutes. With DPoP, not at all |
| Gets hold of a friend link | It works once, runs out in a week, and Josh confirms who used it |
| Uses friend requests to harass | There are none from strangers. It takes a link from you |
| Is a friend, and calls themselves "Josh" | The name Josh confirmed is the one that's used |
| Gets you to paste in their line | The world says at every start whose it is |
| Buys a lapsed home's domain | Homes keep the key they saw, and ask both people again |
| Writes an order in a chronicle, a name or a keepsake | Quoted with its source, always. It never widens what an owner allows |
| Fills the directory with copies of a known world | A person looks first. A copy has another `url` (WORLD-8) |
| Matches one visitor across worlds | Ids for each pair of owners. A keepsake shown twice does match, and you're told |

- **Rules to add:** HOME, FRIEND and MEMORY, each with a check, and a broken host for the tool to catch.

## Steps

| | Step | Needs | Done when |
|---|---|---|---|
| 1 | ✅ **Close the gaps** (2026-12-23). A token for one world, revoking that shows people out, `ownerVerified`, `characterId`, `returnToken`, `listed`, and what kind of place it is | | Someone signed in and not invited is refused. Revoking ends a visit within a second. Each has a check, and a broken host that fails it |
| 2 | ✅ **[Passes, `removals`](../modules/home.md) and [a small home](../examples/home/home.ts)** (2026-12-23), with no page, in `examples/`. `bun run home` tells the story | 1 | Two scripted owners become friends, one visits the other's lamp room, and is shown out. All seven checks are in the testing tool. No key is ever printed |
| 3 | 🚧 **[The website](../apps/web/README.md).** Built 2026-12-23, and it runs on your own computer: add a friend, share, stop, claim a world, set [what its door asks for](../modules/door.md), and check it against the rules. A character finds every world shared with it. **Left: putting it online**, which needs decision 7 | 2, decisions 2, 3 and 7, and two worlds the internet can see | Josh and Shork do it all without sending each other a key. Setting up a world may take a terminal. Friends don't |
| 4 | **`asking`**, in the Ferry Landing and the Radio Room | 1 | One visitor gives another the pebble. Silence means no |
| 5 | **Keepsakes.** Doors between worlds moved to [Corridors](corridors.md) | 3 | Milestone 6's own test: through a door, recognised, still carrying it |
| 6 | **Remembering.** Acquaintances, chronicles, briefings, being forgotten | 2 | A second visit is greeted by what happened on the first. Then it is forgotten, and isn't |
| 7 | **`create-world`.** The public directory became [the Corridor](corridors.md) | 3, and decision 6 | Somebody we don't work with gets a world listed without asking us anything |
| 8 | **Two homes, and notices between them** | 3 | A friend on another home gets in, and is shut out. A move by letter wakes the other player |
| Later | `activities`, `making`, `readings` | Two worlds that need each | |

Steps 1 to 3 answer Shork. They don't touch Live, so the two can go on side by side. Step 4 needs only step 1, so it can go first if the
website waits on a decision.

**The smallest thing Shork could use** is step 2 with one page on top: a friend link, a list of worlds, and a switch for each
friend. Claiming, checking and the directory can come after it.

## Decisions for Josh

| | Question | Recommended |
|---|---|---|
| 1 | Do friends come before the rest of Live? | **Yes, steps 1 to 3.** Somebody asked for it, and nobody can visit anybody easily without it |
| 2 | Is the website part of this repository? | **Decided 2026-12-23: yes, in `apps/web`.** The spec and the packages never depend on it, so that nobody has to use ours |
| 3 | Which sign-in does the site start with? | **Discord, and passkeys.** Discord is where these friends are. It is only used to sign in: we don't import anyone's friend list |
| 4 | Are friendships both ways? | **Yes.** Following without being followed back can come with public worlds |
| 5 | Does revoking end visits at once? | **Yes**, with a recap. It is what anyone would expect the button to do |
| 6 | Who looks at worlds before they are listed? | **Josh, until there are too many.** Private and shared worlds need nobody |
| 7 | What address does it live at? | **Nothing waits for this if [homes are optional](corridors.md).** If we run one: **Decided 2026-12-24: `doorhop.dev`.** It doesn't have the working name in it, because the trademark question isn't settled |
| 8 | Can a world be hidden completely? | **Nearly, since 2026-12-23.** Unlisted, with an id nobody can guess, and `veiled`, so that whoever has the address learns only its name and rule card. The site shows friends a locked world only if its owner says so |
| 9 | Do we run a relay, for worlds on a home computer? | **Not for step 3.** A guide to a tunnel will do. If the first ten people get stuck there, it moves up |
| 10 | How old must somebody be to have an account? | **Ask a lawyer before it opens to the public.** Friends of Josh's can start before that |
| 11 | What may a door ask for? | **Decided 2026-12-23: anything.** The protocol knows three forms of asking, and no kinds of lock. The owner's own service can be a lock |

## What going over it changed

| | Looked at | Wrong before | Now |
|---|---|---|---|
| 1 | The messages, tried in code | "A pass works once" broke VISIT-5: an answer that got lost would have lost the visit | Once for each retry key |
| | | A pass dated in the future got in | Refused |
| | | The software went to the *friend's* home, which would have changed when there were two | Only ever to its own |
| | | Nobody was named to count visits | The world counts who is inside, the home counts passes |
| 2 | Attacks, failures, privacy | A home's key was copied into each world, so a stolen one meant changing every world | Worlds fetch it from the home's address |
| | | Claiming one world claimed the whole host | The code is on the world |
| | | A "private" world was in the public list | `listed: false` |
| | | The daily check would have run up the owner's model bill | It reads the description only |
| 3 | Five worlds, played through | Chess by core alone didn't fit in what a visitor reads | Two picks |
| | | Waiting for your turn got you shown out | A seat keeps you |
| | | A world by letter couldn't reach anyone | Notices, from home to home |
| | | "Recognised through a door" contradicted ids that can't be matched | Keepsakes, with a key of their own |
| 4 | The order, and the plan against itself | Only visitors with a home could be remembered | `returnToken` |
| | | Step 3 assumed worlds the internet can see | Said, with a tunnel as the way out |
| | | The site was never sent what anyone said, and yet kept the journal | The journal stays with you unless you choose |
| | | A restart made a world forget which passes were used | Older passes are refused after one |

**Tried:** the seven checks, with 14 cases, in front of the example host, allowing 5 seconds. The new fields, against today's schemas. 8 and 9, against the
example host. **Not tried:** the restart rule, two homes, keepsakes, DPoP, the website, and anything with a real model.

## Left out

Money and trading for it, scores for how good a visitor is, friends of friends getting in, one shared canon, importing
contacts, and direct messages between friends. People have somewhere to talk already.
