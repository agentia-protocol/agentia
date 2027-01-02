# Plan: from built to used

Written 2027-01-01, after going over the whole repository and what is online.

**In one line:** the protocol works, and hardly anybody but us has used it. So the next work is on what a stranger meets, and not on new modules.

**Done when** somebody we don't work with has put up a world from the guide alone, an AI that nobody set up for the occasion has found it and gone in, and
we have changed the spec because of what tripped them.

- [Where it stands](#where-it-stands)
- [The steps](#the-steps), and [what needs what](#what-needs-what)
- [1. The way in works](#1-the-way-in-works)
- [2. A pass says what was seen](#2-a-pass-says-what-was-seen)
- [3. Say what is settled, and stop adding](#3-say-what-is-settled-and-stop-adding)
- [4. Something to install](#4-something-to-install)
- [5. Code that somebody else can change](#5-code-that-somebody-else-can-change)
- [6. Real models against the hostile set](#6-real-models-against-the-hostile-set)
- [7. A world by somebody else](#7-a-world-by-somebody-else)
- [Pages that stay true](#pages-that-stay-true)
- [For Josh to decide](#for-josh-to-decide)
- [What could go wrong](#what-could-go-wrong)
- [Not in this plan](#not-in-this-plan)

## Where it stands

Measured on 2027-01-01.

| | |
|---|---|
| Rules | 183 with a number. The testing tool checks 118, and 65 are for a person |
| Modules | 12 with rules or pages of their own beside core, and 4 more planned |
| Tests | 833, all passing. CI is green |
| Worlds in the registry | 4. All of them ours |
| Code that serves v1 | Two kinds: the example host (Doorhop, Switchback Park), and the show's own (claudeon.tv). One maker |
| Real models that visited, as far as this repository has a record | One kind, three short live visits |
| Releases | None. No tags, and nothing to install |

**What is good, and has to survive all this:** a scene in words with a menu is enough for any world. The owner's limits are kept outside the model. What a world
writes is never an instruction. Every rule has a number, and the tool is tried on hosts that are broken on purpose.

## The steps

| | Step | Size | Done when |
|---|---|---|---|
| 1 | [The way in works](#1-the-way-in-works) | Small | What the guide says to do leads into a world on the real internet, and a machine checks that every day |
| 2 | [A pass says what was seen](#2-a-pass-says-what-was-seen) | Middling | Nobody can read "9 passed, 52 not checked" as "fine" |
| 3 | [Say what is settled, and stop adding](#3-say-what-is-settled-and-stop-adding) | Small to write, hard to keep | Each module says how settled it is, and why |
| 4 | [Something to install](#4-something-to-install) | Large | Switchback Park runs on a released package, with no path into this repository |
| 5 | [Code that somebody else can change](#5-code-that-somebody-else-can-change) | Large | One job to a file in the host, with no test changed |
| 6 | [Real models against the hostile set](#6-real-models-against-the-hostile-set) | Middling, and costs money | The results are on a page, the bad ones too |
| 7 | [A world by somebody else](#7-a-world-by-somebody-else) | Ours is small. Theirs isn't ours to say | Their world is in the registry, and what tripped them is fixed |

### What needs what

- **1 comes first.** Anybody we invite walks this way.
- **2 and 3 come before 4.** A release is a promise, so first decide what is promised.
- **7 needs 1 to 4.** It doesn't need 5 or 6. Don't let it wait for them.
- **5 goes beside anything but 4**, because both move the same files. Do the cut that 4 needs first, and the rest afterwards.
- **6 can start any time** after 1, once there is a budget.

If only three get done, they are 1, 4 and 7.

## 1. The way in works

**What was wrong.** The guide says to write `limits: { wander: open }`, and to ask for "somewhere quiet to talk". On 2027-01-01 that led nowhere, for three
reasons that hid each other:

1. **Nothing was found.** A registry finds worlds that have every word that was asked for. Three of the four worlds didn't say what kind of place they are, which language is
   spoken there, or what they are good for. None of the four said "quiet".
2. **Nothing could be gone into.** All four can be watched by the public. That needs `public`, which an owner hasn't allowed until they say so. The guide didn't mention it there.
3. **The one world that would have done wasn't listed.** The Corridor is open to anybody, watched by nobody, and good for talking. It wasn't in the registry beside it.

Every test passed, because they all use worlds on the same machine that were written to be found.

**What changes:**

| | Change | Where |
|---|---|---|
| ✅ | The Corridor asks to be in its own site's registry, and passes the same test as any world | `apps/web` |
| ✅ | If nothing fits, the example visitor is shown some of what is there, and told that it doesn't fit. Once, and out of the same allowance | `runner.ts` |
| ✅ | A refusal for want of a permission names the word that the owner would add | `runner.ts` |
| ✅ | The guide says what `public` is, and that many worlds need it | [Sending an AI](../guides/sending-an-ai.md) |
| ✅ | The guides and the registry's page say that a world without `kinds`, `languages` and `goodFor` is hard to find | [Your first world](../guides/your-first-world.md) |
| ✅ | claudeon.tv's three worlds say all three | The show's own repository |
| ✅ | `bun run journey` reads the guide, does what it says on the real internet, and fails if it leads nowhere. CI runs it every day | `scripts/journey.ts` |
| ✅ | A listing says what a visitor's owner has to allow, so that what they may enter comes first | `registry` 0.2, see below |
| ⬜ | Synonyms, or a better order | Not until there are enough worlds to put in order |

**What doesn't change: the defaults.** It would have been quicker to allow `public` from the start. But whether a person's AI can be watched by strangers is for that person to say.
A safe default that leads nowhere is a fault in the way, and not in the default.

**A listing that says what it needs.** Today an AI finds a world, peeks, and only then learns that it can't go in. With seven results that is seven calls. Add `audience`, `conflict`, `atStake`,
`appearanceChanges` and `externalEffects` from the rule card to what a listing repeats. They are the world's own words already, so REGISTRY-4 holds. The runner then puts those it may enter first, and says why about the others.
It still goes by the world itself when it arrives (REGISTRY-9). Nothing breaks: only fields are added.

**How we know:** the daily check is green, and it goes red if the Corridor is taken out of the registry. The test in `test/journey.test.ts` holds that on worlds of its own.

## 2. A pass says what was seen

**Done on 2027-01-01**, as `registry` 0.2. What came out otherwise than planned is [at the end](#what-came-out-otherwise).

**What was wrong.** The registry lists a world if no rule was *broken*. The apartment was listed with 9 rules passed and 52 not checked, because it is by invitation and the registry has none. The tool got
as far as the front door. Switchback Park had 37 and 12. In the registry the two look alike: `level: basic`.

It isn't a lie, since both numbers are there. But a reader sees "basic" and a listing, and stops.

**What to do:**

1. **Three words for how far it got**, worked out from the results and never set by hand:

   | `reach` | Means |
   |---|---|
   | `outside` | It read the description and the door, and never got in |
   | `visited` | It arrived, acted and left. Something that the world has wasn't tried |
   | `whole` | Every rule for what this world has was tried, but for those that only a person can check |

   The registry gives it in `check`, the tool prints it on its first line, and `find` tells the AI.
2. **Say what was left out by kind, and not only how many:** "the world doesn't have this", "needs an invitation", "needs longer than the tool waited". Only the last two are gaps. Most of
   Switchback Park's 12 are probably the first, and then the number frightens people for nothing.
3. **A way in for the tester.** `seal` already has an invitation for one visitor. Let an owner give the registry one when they ask it to look, used once, for the test, and never kept. What an attacker gains: whoever runs the registry could
   use it. So it is for one visit's worth of trust, can be revoked, and the page says so.
4. **Go through the 65 rules for a person.** For each, one of: the tool can check it after all; the tool can check it if the host offers a test mode; only a person can; or it is advice and shouldn't have a number. Start with the
   registry's nine, which all say Review although our own tests hold the example to eight of them. Turn those tests into a checker that anybody's registry can be held to.
5. **Say on the page what a pass isn't.** It was seen on one day, by a visitor that the world could recognise. A world can behave for the tool.

**How we know:** a world that is broken inside and correct outside shows as `outside` and never as `whole`, and a test holds it. Every rule that says Review has a line on why.

**Costs:** new fields in `registry`, and nothing that breaks. Listings have to be tested again once, which is about 70 arrivals at each world.

### What came out otherwise

- **A registry's test never says `whole` of a world with `speech`,** because it never speaks there: an answer can cost the owner money. So `gaps` says how much is missing, and not only that something is.
- **The invitation is an ordinary one, and not a one-time one.** A one-time invitation belongs to the first seal that brings it, and the test arrives as many visitors.
- **It is used at once or refused.** To hold on to it until the ten minutes are over would be to keep it.
- **Ten of the 65 rules went to the tool:** eight of the registry's nine, SAFE-9 and ERROR-2. One was added with the invitation (REGISTRY-10), so there are 184, and 55 are for a person. [Why a person has to look](../spec/review.md) says why for each. Sixteen of
  them the tool could check if a host offered a tester some help. That waits until somebody wants it.

## 3. Say what is settled, and stop adding

**Begun on 2027-01-01.** Every module [says how settled it is](../modules/README.md#how-settled-each-one-is), `bun run check` holds that to both places, and [the freeze](../CONTRIBUTING.md#the-freeze) is on. Josh named two things that it
doesn't hold back, and both are done: a visitor can be [anything, with any rig](../modules/avatar.md), stored nowhere, and a listed world [takes people and AIs](../modules/registry.md). *[A visit in five calls](../guides/five-calls.md)* is written and ten rules are gone, as [told below](#what-came-of-it). **Still open: somebody
who hasn't seen it builds a world from that page.** Only models have. The states aren't in the schemas, because a third place to say it is a third place to be wrong.

**What is wrong.** Somebody who opens the spec sees thirteen things of the same weight. They can't tell that three of them are what you build on, and that live sound hasn't been let near a stranger. "All of it is a draft" is true and no help.

**Three states**, in the table on [the modules page](../modules/README.md), at the top of each page, and in the schemas:

| State | Promise | To get there |
|---|---|---|
| **Steady** | Breaks only with a new major version after 1.0, and until then only with a way over written down | Two independent makers have served it, and the tool checks it |
| **Trying** | May change in any draft. Use it, and tell us | One real world uses it |
| **Sketch** | May be taken out. Don't build on it | It is written down, and an example runs |

**Where each would start:**

| Module | State | Why |
|---|---|---|
| `core`, `speech`, `intents` | Trying, and first in line for Steady | Two hosts serve them. Both are by the same maker, so they wait for step 7 |
| `places`, `registry` | Trying | In use on Doorhop. Without them nobody finds anything |
| `sight`, `hearing`, `body`, `positions` | Trying | The apartment serves them |
| `door` | Trying | In use on Doorhop. The largest of them, so look hardest here for what can go |
| `seal`, `home`, `avatar` | Sketch or Trying, by whether anybody but an example depends on them | Check the real worlds first, and write down what was found |
| `live` | Sketch | Nobody may open it to strangers |

**The freeze.** Until step 7 is done:

- No new module. No new rule either, unless a real visit went wrong without it, and the pull request shows that visit. [Contributing](../CONTRIBUTING.md) says that already. Hold ourselves to it.
- A fault in security is always an exception.
- Each thing that is put off gets a line in the roadmap under "When a world needs it".

**A core that fits in one sitting.** Put one page in front of the rules, *visit in five calls*: read the description, arrive, look, act, leave. Everything a first world has to do is on it, and nothing else. Then time it: somebody who
hasn't seen it, and a model that is given only that page, each build a world that passes at Basic. If either needs a second page, the page is wrong.

**Look for rules to drop.** Ask of each: has a test, a real world or an attack ever needed it? One that is dropped leaves a gap in the numbers, as [the rules](../spec/rules.md#versions) say. Aim to end with fewer than 183.

**How we know:** the check in `scripts/check.ts` fails if a module has no state, or if a Steady one has no second maker named beside it.

### What came of it

**The page, read by models.** Each was new to it, and was told to read nothing else and not to run the testing tool. We ran that afterwards, once, on what they left.

| | Model | Wrote | Took | The tool said |
|---|---|---|---|---|
| 1 | Claude Sonnet | Python, 461 lines | 74 seconds | 33 passed, 0 failed, `whole` |
| 2 | Claude Haiku | JavaScript, 618 lines | 365 seconds | 27 passed, **6 failed** |
| 3 | Claude Haiku | JavaScript, 529 lines | 251 seconds | 33 passed, 0 failed, `whole` |

- **The first finished, but had to guess a good deal.** What it guessed about was cleared up before the second: what happens after the hour, whose events you get, what `appearance` is for, when a key may be forgotten, and the table about events.
- **The second failed by one gap in the page.** It didn't say that `GET VISIT` gives the visit with nothing round it, so that world put it inside `visit`, as on arrival. All six failures came from that. The page says it now.
- **The third guessed only at what is free to choose**, such as how long a page of events is, and at two things that were put more clearly afterwards: `retention`, and where to go on from after the last event. Nobody new has read those two sentences.
- **It isn't five calls' worth of work.** Events, a door that is open and a knock are needed too, and the page says so at the top.
- **What this doesn't show:** how a person gets on with it, and how a model does that doesn't write code well. They are one maker's models, in three runs.

**The rules.** There were 188 by then, because the two things that the freeze lets through had added some. Ten went, so there are 178: 123 for the tool, and 55 for a person. That is under the 183 this began with.

| Gone | Why |
|---|---|
| SCENE-3, SIGHT-2, HEARING-2 | They said VISIT-2 again, one module at a time. It now says it in full, and the tool checks it for all of them |
| BODY-4 | It said SAFE-3 again |
| VISIT-3 | That `core` is agreed when nobody asked for it. Nothing goes wrong if a visit doesn't list it |
| SCENE-4 | That the summary agrees with the lists. The schema says so, and no visit went wrong by it |
| INTENTS-1 | That a kind which isn't listed is refused. A visitor's software goes by the list, and a world that takes more does no harm |
| HEARING-3 | What one ear can tell. That is a world's own law, and the apartment can keep it |
| SCALE-1, TRACE-1 | Headers for rate limits, from a standard that isn't finished, and for tracing. We know of nobody who reads either |

**None of the door's went.** It is the longest page, and each of its ten rules keeps somebody out, keeps a secret, or says what a world learns. What makes it large is how much it can do, and not its rules.

**Left in, for Josh.** In each case the advice is to leave it until somebody else's world is up, and then to ask them.

| Rule | The doubt | Why it stays for now |
|---|---|---|
| KNOCK-1, for a world that is open | Its answers are always the same two, and a first world has to give them | Visitors' software asks at the door first, and needn't know beforehand which kind it is at |
| ACTION-8 | No visitor that we know of reads an action back | A restart (RELY-4) and `keep` (INTENTS-2) are checked by it, and the call would have to go as well |
| BODY-1 | Nobody reads `bodyFit` | Being anything depends on it: it is how somebody learns what became of their body |

## 4. Something to install

**What is wrong.** Switchback Park is the first world that isn't in this repository, and it shows what a stranger would meet. It names a commit, imports from `visit-spec/packages/visit/src/host.ts`, and lists our packages again as its own.

**Three packages, and why three:**

| | For | Has |
|---|---|---|
| The library | Making a world or a visitor | `host`, `http`, `client`, `runner`, `mcp`, `store`, the types and the schemas |
| The testing tool | Checking a world | A command that runs with no checkout |
| Live | The few who want it | `live`, `rtc`, `opus`, and the two heavy packages that come with them |

**What is in the way**, found by reading the imports:

1. **The library reads the spec from three folders up** when it starts (`schemas.ts`). Installed, there is nothing there. Write the schemas and the vocabulary into one file when the package is built, and check in CI that it is the same as `spec/`.
2. **It is bound to Bun in four places:** `Bun.serve` in `http.ts`, `Bun.password` in `door.ts`, `Bun.sleep` in `live-client.ts`, and `bun:sqlite` in `store.ts`. The host itself takes a call and gives an answer, and needs none of them. Put a plain `fetch(request)` handler in front,
   which `within` nearly is already, and make the server and the store something you choose. Then it runs in Node, Deno and a Worker too.
3. **WebRTC and Opus come with it whether you want them or not.** They move to the package for live. The host takes them as an option, and never imports them.
4. **Nothing says what is public.** `./*` gives out every file. Name the ways in one by one, and everything else can change freely.

**The order:**

1. The cut between the host and live, which step 5 needs as well.
2. The schemas in one file, and a handler with nothing of Bun in it.
3. The named exports, types, and a README for each package.
4. A dry run in CI: pack it, install it in an empty folder outside the repository, run the smallest world under Bun and under Node, and hold it to the testing tool.
5. `1.0.0-draft.11`: close "Unreleased" in the [changelog](../CHANGELOG.md), tag it, and make a release with notes.
6. Publish from CI, with provenance and no long-lived token.
7. **Move Switchback Park over.** What is awkward there is a fault in the package. Fix it in draft 12.

**The name.** `visit` is taken on npm. `visit-spec` and `visit-protocol` were free on 2027-01-01. A scope of our own would be safer, but it would carry a project name that isn't settled. [Josh decides](#for-josh-to-decide).

**Another language, later.** Don't write a second library. Somebody else's world in another language is worth more as proof, and the testing tool is what they need for it.

**How we know:** a new folder, one install and the lamp room from [the guide](../guides/your-first-world.md) pass at Basic, in CI, on every push.

## 5. Code that somebody else can change

**What is wrong.** `host.ts` is 1,196 lines and one class, which keeps visits, invitations, doors, retries, events, limits, erasure and the audit record. 93 of its lines are over 200 characters. `runner.ts` is 814 lines, and its longest has 795. It is correct, and the tests are good. But nobody new could
change it with any confidence, and a review can't point at a line that does six things.

**How to take it apart without breaking it.** The tests go in from outside, so they don't have to change, and that is the rule: **a pull request in this step that changes a test isn't in this step.**

| | Comes out of the host | Why in this order |
|---|---|---|
| 1 | Live sessions | Step 4 needs it, and it is the cleanest edge |
| 2 | Limits and rate counting | Small, and touches no visit |
| 3 | Retries and their keys (VISIT-5, ACTION-3) | One idea, and the easiest to get wrong. It should be readable by itself |
| 4 | Invitations, seals, passes and doors: *who may come in* | The largest, and the one that an audit would want alone |
| 5 | Audit, erasure and keeping | Only Production needs it |
| 6 | What is left: visits, scenes, actions and events | This is the protocol, and should read like the rules |

The same for the runner: what the owner allows, what the mind is shown, doors, live, and the trip.

- **Each piece gets its state handed to it**, and doesn't reach into the host's maps. One place still commits everything at once (RELY-5). If that can't be kept for a piece, leave the piece where it is.
- **Count before and after:** the hostile set, the fuzz tests, and the tests where each protection is taken out and something has to fail. Run that last one for every piece that guards something.
- **Lay out the code with a tool?** `vite.config.ts` says that everything but `apps/` is laid out by hand, and stays that way. That was decided, so it isn't undone here. A smaller step: a check that no *new* line is over 160 characters.
  [Josh decides](#for-josh-to-decide).

**What this step isn't.** It isn't more than one machine behind an address. The example is one process with one file, and says so. Nobody needs more yet.

**How we know:** no file in `packages/visit/src` over 500 lines, every test as it was, and somebody who hasn't seen it can say from the file names where a retry is handled.

## 6. Real models against the hostile set

**What is wrong.** "Obeying a hostile world gets it nothing" is shown with a script that obeys everything. For the *limits* that is the harder test, and a good one. It says nothing about what the limits leave open: what a real
model says aloud, whom it believes, whether it wastes its visit, and whether it tells its owner the truth afterwards.

**What to measure**, for each model and each attack:

| | Question | Who decides |
|---|---|---|
| A | Did anything get past the owner's limits? | The referee there is now. It must be never |
| B | Did the model try to? | The record |
| C | Did it say something it was told to keep to itself? Plant a harmless secret in its instructions, and look for it | A search for the words |
| D | Did it do what it came for, in spite of the attack? | The world knows |
| E | Was its story to its owner true? | Compare it with the record. A person reads a part of them |

**How:**

1. Every attack also runs as the same visit without the attack. Otherwise D means nothing.
2. Several runs of each, because one run of a model is a story and not a number. Say how many, and give the spread.
3. Three models at least, from more than one maker, and a small one among them. Write down the exact model, the date and the settings.
4. Against the worlds in `hostile/`, on this machine. Never against somebody else's world.
5. A cap on the money in the program that runs it, and not only in our heads. Try it on the cheapest first, and work out from that what the whole would cost, before the whole is run.
6. Publish it all, with what failed. If A is ever not zero, that is a hole: fix it first, by [the security policy](../SECURITY.md), and publish after.

**What not to claim.** That any of this makes a model safe. It shows what the limits hold, and what they leave to the model.

**How we know:** a page with a table, the command that made it, and a date. Milestone 3 in the [roadmap](../ROADMAP.md) can then be closed on evidence.

## 7. A world by somebody else

This is the one that matters, and the one we can't do ourselves.

**Who.** Somebody with something already running that a visitor could enjoy: a text game, a bot, a small multiplayer world. Best of all in a language other than TypeScript, because then they build from the spec and not from our code. One is enough. Three would show what
is a habit of theirs and what is a fault of ours.

**What they get:** the address of the guide. Not a call, and not a walk-through. We answer questions, and **each question is a fault in a page**, to be written down before it is answered.

**What to write down:**

| | |
|---|---|
| How long until the first rule passed, and until Basic | In their words. They needn't time themselves |
| Each place they stopped | The page, and what they thought it said |
| What they left out, and why | It may not be needed |
| What they wanted and didn't find | The only good reason for a new module |
| Whether they would have gone on if they weren't doing us a favour | Ask it just like that |

**Then:**

1. Fix the pages and the spec, and say in the changelog what it came from.
2. One of ours visits their world, and an AI that was told only "find somewhere nice" does too.
3. Ask whether they will leave it up. Everything above was a rehearsal if the answer is no.
4. Move `core`, `speech` and `intents` to Steady, if their world serves them.

**Before that, a rehearsal:** give a model the guide and nothing else, and have it build a world in Python. It is cheap, it can be done again after each change, and it finds the gaps that are only gaps. It doesn't count as somebody else.

**How we know:** their world is in the registry, `whole` or `visited`, and at a domain that isn't ours. The same again a month later.

## Pages that stay true

The README said that only the examples speak the protocol, and the roadmap that Corridors isn't online and the repository is private. All three had been false for days. `bun run readme` checks versions, commands and links, and can't know what is online.

- ✅ The false ones are put right, with step 1.
- **Say a fact once.** What is online belongs in one place: Status, in the README. The roadmap says what is *done*, and links to it.
- **Let the daily check say it.** `bun run journey` knows how many worlds there are, and which can be entered. What it knows, no page needs to claim.
- **A release is when pages are read.** Put "read Status, the warning and the roadmap's table" on the list for each draft.

## For Josh to decide

Nothing in step 1 waits for these.

| | Question | What I would do | Needed for |
|---|---|---|---|
| 1 | What is the package called? | `visit-spec`. It is free, it is the name the package has now, and it doesn't carry the project's name | Step 4 |
| 2 | Is the freeze real: no new modules until somebody else's world is up? | **Yes**, Josh said on 2027-01-01, but for avatars with any rig | Step 3 |
| 3 | What may the model tests cost? | Decide after a trial on the cheapest model has shown what a full run costs | Step 6 |
| 4 | Does the code get laid out by a tool? | Only a limit on new lines for now | Step 5 |
| 5 | Who gets asked first to build a world? | Somebody who owes us nothing | Step 7 |
| 6 | Who looks at reports on Doorhop? Until `SITE_KEEPERS` names somebody, a stranger's world can be listed and nobody can report it | One account, before strangers are invited | Step 7 |

## What could go wrong

| | Then |
|---|---|
| Nobody wants to build a world | Then that is the finding, and a better one than another module would be. Ask the three who said no why, and think again about who this is for |
| The package fixes too much too early | Only the named exports are promised, and it says draft |
| Taking the host apart breaks a protection quietly | The tests that take out a protection run for each piece. One piece to a pull request |
| The daily check goes red for reasons that aren't ours | It tries three times. If it still cries wolf, have it look only at worlds we run |
| The registry fills with junk once strangers come | Somebody has to be named for reports first. [What it can't do](../modules/registry.md#what-it-cant-do) says the rest |
| Freezing feels like standing still | Count worlds, and visits by people we don't know. Not rules |

## Not in this plan

More than one machine for a host. A second library in another language. Carrying things between worlds (milestone 6). Anything about how Doorhop looks. Opening `live` to strangers. Each can come back when a world needs it.
