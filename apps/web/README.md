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

The site can then also set what it takes for anybody else to get in: a code, a name and password, a question, a Discord server, signing
in somewhere, your yes each time, or a service of your own. They can be put one after another, and a world can have several ways in. Whoever
comes by [the door](../../modules/door.md) needs no account here.

To work on the page, run `SITE_URL=http://localhost:4201 bun apps/web/server/main.ts` and, beside it, `bun run site:dev`.

## Settings

| Variable | |
|---|---|
| `SITE_URL` | Where people reach it, such as `https://home.example`. HTTPS, except on your own computer. **It can't change later:** passkeys and every world's setting depend on it |
| `SITE_SECRET` | 32 characters or more. It locks the signing keys in the database. Lose it, and every home needs a new key |
| `SITE_DATABASE` | The file everything is in. Back it up, and keep `SITE_SECRET` somewhere else |
| `SITE_NAME` | What a passkey is called on somebody's device |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Turns on signing in with Discord. Its redirects are `<SITE_URL>/api/discord/back` and, for doors that ask for a Discord server, `<SITE_URL>/door/back`. Register both |
| `CLIENT_ADDRESS_HEADER` | The header your own proxy puts the caller's address in, for the limits. Only if every call comes through that proxy |
| `PORT`, `HOST` | Where it listens |

It is one process and one file. Run one of it, not two.

## Putting it online

It needs a computer that is always on, an HTTPS address that will never change, and a disk that is still there after a restart.

```sh
docker build -f apps/web/Dockerfile -t home .
docker run -d --restart unless-stopped -p 127.0.0.1:8080:8080 -v home-data:/data \
  -e SITE_URL=https://home.example -e SITE_SECRET="$(cat site-secret)" \
  -e CLIENT_ADDRESS_HEADER=x-forwarded-for home
```

1. **Choose the address first.** Passkeys, and every world that trusts a home here, are tied to it.
2. **Make the secret once,** with `openssl rand -hex 32 > site-secret`, and keep a copy away from the server.
3. **Put a proxy in front** that does HTTPS, such as Caddy. Leave `CLIENT_ADDRESS_HEADER` out if anybody can reach the container without it.
4. **Copy the database every day.** `VACUUM INTO` makes a copy while it runs. A copy without the secret opens nobody's worlds.
5. **Look at `/healthz`** from somewhere else. It answers `ok`.

A world on somebody's own computer needs a tunnel, so that the site and visitors can reach it at an HTTPS address.

## What it keeps

Names, passkeys (the public half), Discord ids if used, who is friends with whom, worlds, and what is shared. No passwords, email addresses
or visits. Keys, sessions and links are kept only as hashes, and signing keys are locked. Deleting an account removes all of it at once,
except what is needed to show people out of worlds that haven't confirmed yet.

**Of doors:** what each asks for, locked with `SITE_SECRET`. Passwords for a world are only kept as hashes. Of whoever came by one, the last
thousand for each world: the character's name, the owner's name if a lock found it or they gave it, by which way, and when. A Discord id is never kept for
this, only a mark that can't be turned back into it. After 38 days without a visit it is forgotten.

## What could go wrong

| Somebody | What stops them |
|---|---|
| Copies the database | Signing keys are locked with `SITE_SECRET`. They do learn who is friends with whom |
| Gets into the server | **They can enter every world of everybody here.** Nothing on this page stops that |
| Types in an address inside our network | Each address is looked up once and checked, and only that one is connected to. No redirects ([reach.ts](../../packages/visit/src/reach.ts)) |
| Adds somebody else's world | It has to take this home's word before it can be shared |
| Guesses at a door's code | Five tries a knock, 300 an hour for a world. They can use those up, and hold up others who need to type something |
| Sends somebody the page of their own knock | The page shows a code, and whoever opens it has to compare it. For a friend's page on this site, it opens only for that friend |
| Sets a service or a sign-in inside our network as a lock | The same checks as for any address typed in |
| Has us check a world that isn't theirs | Only one that takes this home's word is checked, one at a time, for ten minutes at most |
| Finds a friend link | It works once, and its owner still says whether it is them |
| Sends a signed-in person to a page of theirs | Changes are only taken from the site's own page |

## Not here yet

- **It isn't on the internet.** It needs an address that doesn't have the project's working name in it, somewhere to run, and a Discord app.
- **A directory** of worlds anybody can find, and pictures.
- **The full check** leaves out live sessions and what needs somebody to speak.
- **Reporting somebody**, and the age question. Both have to be settled before strangers can join.
