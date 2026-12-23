# The testing tool

It visits a world, holds it against [the rules](../../spec/rules.md), and names each one that is broken.

```sh
bun run conformance <address> [world] [--level basic|production] [--restart <command>] [--home <port>] [--no-speech] [--patience <seconds>] [--json]
```

| | |
|---|---|
| `world` | One world by its id. Left out: every world in the list at that address, so name one that says `listed: false` |
| `--level` | The level to hold it to. Left out: the one the host says it meets at `GET /host`, or Basic |
| `--restart` | A command that stops the host dead and starts it again. Without it, nothing is known about restarts |
| `--home` | For a world with [`home`](../../modules/home.md), on this machine: the tool is its home, on this port. Start the world with `http://127.0.0.1:<port>/h/checker` for its home's address |
| `--no-speech` | Say nothing to anyone. Use it where an answer costs money |
| `--patience` | The longest it will wait to see an idle visit end. 5 seconds unless you say |
| `VISIT_INVITATION` | An environment variable with the invitation, for a world that needs one |
| `VISIT_DOOR` | An environment variable that says how to get past the [door](../../modules/door.md): `{"way": "…", "answers": {"code": "…"}}`, by the name of each field |
| `VISIT_ONE_TIME_INVITATION` | An environment variable: an unused [one-time invitation](../../modules/seal.md), for one world. The tool uses it up |
| `VISIT_ISSUER`, `VISIT_CLIENT_ID`, `VISIT_CLIENT_SECRET` | Environment variables for signing in as whoever runs the world. At Production, most rules need them |

It exits with 1 if a rule is broken, and with 2 if the world can't be reached or described.

**Only point it at a world you run, or have been asked to test.** It makes up to 60 short visits, called
"Checker". It says about a dozen short things, and does a few things from the menu that the world itself calls
harmless.

## At Production

It needs an OAuth client that may ask for [every scope](../../spec/production.md#signing-in). The secret is only ever
sent to `VISIT_ISSUER`, whatever issuer the host names. On top of what it does at Basic, it:

- makes about 75 visits in all, and erases a few of its own;
- makes a few invitations for "Checker", and revokes them at the end;
- reads the lists of visits, invitations and audit records;
- goes over the limit of one of its own visits, if that is 600 calls a minute or fewer;
- runs the `--restart` command twice. **That cuts off everybody else who is there**, so use a copy of the host.

`bun run production` does all of this to the example, on this machine.

## Homes

At a world with [`home`](../../modules/home.md), the tool can only check passes by signing some, good and bad. So it has to be the world's home while it
looks, with a key it makes up each time. In about 20 more visits it brings passes that are altered, out of date, used, or for somewhere else,
and shows its own visitors out. **Never leave a world open with this for its home.** Without `--home`, those rules are reported as not checked.
A world that is only by invitation is then looked at whole, because the tool can sign its own way in.

## Doors

At a world with [`door`](../../modules/door.md), it knocks by every way there is and gives up to ten wrong answers. The owner may be asked to say yes to a "Checker". With
`VISIT_DOOR` it also goes in that way, about 60 times.

## Seals

At a world with [`seal`](../../modules/seal.md), it shows seals from keys it makes up, good and bad, in about 20 tries to arrive. With a one-time
invitation it also checks that only the first seal can use it. **Its owner then sees a "Checker" on their list**, and can revoke it.

## Live sessions

At a world with [`live`](../../modules/live.md), it also starts about 20 live sessions over WebSocket, in about 30 more visits. In them it:

- uses tickets and secrets twice, and tries somebody else's;
- breaks its connection and comes back, and stops reading for 10 seconds;
- **floods one session of its own**, with up to 10,000 small messages in 5 seconds.

With `--patience 61` it also waits to see that a ticket runs out. It doesn't connect over WebRTC. A world that is only live
that way is reported as not checked.

## What a pass means

It passes what can be checked of that level from outside. The report also lists:

- **Not checked:** rules that didn't apply, or that it couldn't get far enough to see, and why.
- **Passed, but:** the part of a rule it couldn't see.
- **For a person:** rules nobody can check from outside, such as whether the rule card is true.

It checks `core`, `speech`, `intents`, `sight`, `hearing`, `body`, `positions`, `live`, `home`, `door`, `seal` and `places`. It says so when a world has a module it has no checks for.

## How the tool is tested

Every rule it checks has at least one deliberately broken host that it has to catch, for
[Basic](../../test/conformance.test.ts) and for [Production](../../test/production.test.ts). It also has to find nothing wrong with worlds that are unusual and correct: by invitation, closed, with
room for one, or with only `core`.

## Attacks

[The hostile set](hostile/README.md) is separate. It attacks a visitor's software and a host with text that gives orders.
