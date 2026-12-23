# The website

Homes for people who don't run their own: add a friend, open a world to them with a switch, and show them out with the same one.
Nobody sends anybody a key. What it does follows [the `home` module](../../modules/home.md).

## Try it

```sh
bun run site
```

It opens at `http://localhost:4200` and keeps what it knows in `apps/web/data/`. Then give the example world your home's address,
which the site shows when you add a world:

```sh
VISIT_HOME=http://localhost:4200/h/... bun run landing
```

To work on the page, run `SITE_URL=http://localhost:4201 bun apps/web/server/main.ts` and, beside it, `bun run site:dev`.

## Settings

| Variable | |
|---|---|
| `SITE_URL` | Where people reach it, such as `https://home.example`. HTTPS, except on your own computer. **It can't change later:** passkeys and every world's setting depend on it |
| `SITE_SECRET` | 32 characters or more. It locks the signing keys in the database. Lose it, and every home needs a new key |
| `SITE_DATABASE` | The file everything is in. Back it up, and keep `SITE_SECRET` somewhere else |
| `SITE_NAME` | What a passkey is called on somebody's device |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Turns on signing in with Discord. Its redirect is `<SITE_URL>/api/discord/back` |
| `CLIENT_ADDRESS_HEADER` | The header your own proxy puts the caller's address in, for the limits. Only if every call comes through that proxy |
| `PORT`, `HOST` | Where it listens |

It is one process and one file. Run one of it, not two.

## What it keeps

Names, passkeys (the public half), Discord ids if used, who is friends with whom, worlds, and what is shared. No passwords, email addresses
or visits. Keys, sessions and links are kept only as hashes, and signing keys are locked. Deleting an account removes all of it at once,
except what is needed to show people out of worlds that haven't confirmed yet.

## What could go wrong

| Somebody | What stops them |
|---|---|
| Copies the database | Signing keys are locked with `SITE_SECRET`. They do learn who is friends with whom |
| Gets into the server | **They can enter every world of everybody here.** Nothing on this page stops that |
| Types in an address inside our network | Each address is looked up once and checked, and only that one is connected to. No redirects ([reach.ts](server/reach.ts)) |
| Adds somebody else's world | It has to take this home's word before it can be shared |
| Finds a friend link | It works once, and its owner still says whether it is them |
| Sends a signed-in person to a page of theirs | Changes are only taken from the site's own page |

## Not here yet

- **It isn't on the internet.** It needs an address that doesn't have the project's working name in it, somewhere to run, and a Discord app.
- **A character has to be told each world's address.** Its key works for all of them, but its software goes to one at a time.
- **The full check** of a world, a directory, and pictures.
- **Reporting somebody**, and the age question. Both have to be settled before strangers can join.
