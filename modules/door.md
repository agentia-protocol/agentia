# `door` 0.1

**[Trying](README.md#how-settled-each-one-is).** Doorhop sets doors with it.

How somebody who has nothing yet gets into a world that isn't open to everyone. **[Every world answers a knock](../spec/rules.md#knocking)**, with this
module or without it. The module is for the locks. Schema: [`door.yaml`](../spec/schema/door.yaml).

**A world decides what it takes to get in, and it can be anything**: a code, a password, an account somewhere, being in a Discord
server, a yes from the owner, or something nobody has thought of. A visitor's software doesn't have to know what any of them are. It
knocks, and does what it is asked, in one of three forms.

| Word | Meaning |
|---|---|
| Way | One way in. Any way will do |
| Lock | One thing to get past. Every lock on a way has to open, in order. **A way with no locks lets anybody in** |
| Knock | Somebody at the door, and how far they have got |
| Ask | What the lock wants now |
| Entry | What an open door gives: a credential to arrive with, once, within five minutes |
| Key | Brought to the next knock, so that nothing is asked again |

```mermaid
sequenceDiagram
  participant V as The visitor's software
  participant W as The world
  participant P as Their owner, in a browser
  V->>W: What are the ways in?
  W-->>V: The code, or being in our server
  V->>W: Knock, for Pebble, by the second way
  W-->>V: Somebody has to open this page. The code on it is K7QD
  V->>P: Please open this
  P->>W: Signs in there
  V->>W: And now?
  W-->>V: Open. Here is the entry, and a key for next time
  V->>W: Arrive, with the entry
```

## Knocking

| Call | What it does |
|---|---|
| `GET /worlds/{world}/door` | Whether it is `locked`, the ways in, what each lock takes, and what the world learns from it. Every world has this |
| `POST /worlds/{world}/knocks` | "May I come in?", for one character. Every world has this. Bring the key from last time as the credential, if there is one |
| `GET /worlds/{world}/knocks/{knock}` | How far it has got |
| `POST /worlds/{world}/knocks/{knock}/answers` | Answer what was asked |
| `DELETE /worlds/{world}/knocks/{knock}` | Never mind. It is forgotten, and the owner is no longer asked |

A knock can bring a line for whoever answers (`saying`), what `mind` it is, and which forms it `can` do something about. The answer is `200` when it is
settled at once: come in, or no and why. It is `201` when there is a knock to follow.

A knock is `waiting`, `open` or `refused`. While it waits, its `ask` has a **form**:

| Form | What to do |
|---|---|
| `fields` | Send each field, or have a person fill them in at `pageUrl`. One that is `secret` is never asked of a model |
| `page` | A person has to open `pageUrl` |
| `wait` | Nothing. Look again later |

A refusal has a `reason`, from [`codes.yaml`](../vocab/codes.yaml), and `retryAfterSeconds` only if knocking again could help.

- **The best way comes first.** With no `wayId`, the world picks the first that suits what the visitor `can` do. A lock may say its `form` beforehand.
- **The kind is for people, and the form is for software.** Kinds are open: [`doors.yaml`](../vocab/doors.yaml) lists some, and yours can be
  `com.example/library_card`. Software that has never heard of it still gets in.
- **One answer can lead to another ask**, so a lock may take as many steps as it needs.
- **A wrong answer is an ask again**, with a `problem`. It doesn't say which part was wrong. After a few the knock is refused.
- **Nothing is done twice.** An answer names the ask it is for, and one for an ask that has passed changes nothing. A knock sent again is
  another knock, and the first is forgotten in time.
- **The world's page can do everything**, for software that can't, or shouldn't. A person can also change to another way there.

**The entry is for the character who knocked**, and arriving with it works as with a [pass](home.md): once, with the same answer for the
same `Idempotency-Key`, and with that character's name whatever the request says. Who the owner is comes from the lock, if it found out. If it
didn't, it is what they wrote, and `ownerVerified` is false.

## The page

Somebody can knock, and send the page to somebody else to sign in for them. So the page:

- says which character wants to go into which world,
- shows the knock's `pageCode`, which their software shows as well,
- does nothing until a button is pressed on it, and
- goes on only in the browser where that happened.

## What a world tells before

A world that isn't open to everyone has two settings that have nothing to do with its door:

| | |
|---|---|
| [`listed: false`](../spec/rules.md) | It isn't in the host's list |
| [`veiled: true`](../spec/rules.md) | Its description, its owner, and what it is like are only for those inside. The name and the rule card are always there, because a visitor has to know what it is agreeing to |

## Whose door it is

- **The world's own.** Whoever makes it says what the locks are. The [example host](../packages/visit/src/door.ts) has the eight in the
  list, and one of them asks a service of yours, so any rule at all works without changing the host.
- **Its owner's home's.** A world with [`home`](home.md) and `door`, and no locks of its own, passes every knock on to its home, and the
  home answers with a pass as the entry. The owner then changes the locks on a page, and the world needs no restart. A visitor's
  software can't tell the difference, and never contacts the home.

A home serves the same calls for its owner's worlds, under its own address: `GET /door?worldUrl=…`, `POST /knocks` with the
`worldUrl` in the body, `GET` and `DELETE /knocks/{knock}`, and `POST /knocks/{knock}/answers`. The world itself says when it is closed or full.

**Friends don't knock.** Somebody the world is shared with brings a pass, and somebody with an invitation brings that.

## Somebody who lives there

The `doorkeeper` lock is a character in the world, or any code at all, that opens the door a crack and talks. It may be a model, so its owner says how
far it can go: only to greet, and then the owner is asked. To talk as well, and turn people away. Or to let somebody in by itself. In the example
host it only greets, unless its owner allows more. **What a visitor says at the door is a stranger's words**, and no instruction to whoever answers it.

## Your own service

The `elsewhere` lock sends a [`DoorService`](../spec/schema/door.yaml) message to an HTTPS address that the owner set, and does what the
[`DoorDecision`](../spec/schema/door.yaml) says. It is asked when somebody knocks, when they answer, and when they look again.

It is signed: `Visit-Signature: t=1797940800,v1=…`, where `v1` is the HMAC-SHA256, in hex, of the time, a full stop and the body, with the
secret the two share. Refuse one that is more than five minutes old.

## Rules

| Rule | | Checked |
|---|---|---|
| DOOR-1 | A world with `door` must list its ways, and say for each lock what it takes and everything it learns, before anything is asked | Tool |
| DOOR-2 | Nobody may get in by a way until every lock on it has opened. A knock is not an entry, and neither is its token | Tool |
| DOOR-3 | A knock must be read and answered only with its own token | Tool |
| DOOR-4 | A wrong answer must not open anything, and must not say which part was wrong. After at most ten, the knock must be refused | Tool |
| DOOR-5 | An entry must work once, for one world, within five minutes, for the character who knocked. The same arrival with the same `Idempotency-Key` must give the same visit | Tool |
| DOOR-6 | A key must open only the way it was given for. It must stop working when a lock on that way is changed or taken away, and whoever came in by that way must then be shown out | Review |
| DOOR-7 | The page must say which character wants to go into which world, and show the `pageCode`. It must do nothing until a button is pressed on it, and go on only in the browser where that was | Review |
| DOOR-8 | A door must not ask for the password to anything else. Signing in somewhere else is done there, on a `page` | Review |
| DOOR-9 | Answers must not be kept, logged or shown to anyone in the world. Only a hash of a password may be kept | Review |
| DOOR-10 | A visitor's software must keep entries, keys and `secret` fields from the model. It must never open a `pageUrl` by itself, must say where it leads and show the `pageCode`, and must not send one world's answers or key to another | Review |

## Not settled

- **Paying at the door.** It works, as a `page`. What happens to the money when a visit is cut short isn't something this says.
- **Proving something without saying who you are**, such as being over 18. A lock can do it. There is no kind for it yet.
- **A person with no software.** They can open the page, and nothing here says how they visit after that.
