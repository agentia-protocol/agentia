# The website

It is called **Doorhop**, and will be at `https://doorhop.dev`. It isn't there yet. The hall inside it is still the Corridor.

Two pages. `/` is [the Corridor](#the-corridor), which anybody can walk with no account, and `/home` is where the accounts are.

`/home` gives homes to people who don't run their own: add a friend, open a world to them with a switch, and show them out with the same one.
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

## The Corridor

The front page is a hall in 3D, with a door for each world on a list. Each door looks the way its world says it does, or is a plain one. Over it the
hall writes the world's name, the address it really leads to, and whether it is open. Walk with the arrow keys or WASD, or click where you want to go. Without 3D, the same
hall is a list with buttons, and it can all be done with a keyboard.

**You choose how you look before you walk in:** a plain figure, something from the wardrobe in your own colors, or [a file of yours](../../modules/avatar.md) (`.glb`, `.vrm`, `.fbx` or `.obj`, up to 20 MB). You see the hall
from as high as your eyes are. *See yourself* shows you what the others see, and *Change clothes* takes you back to the front step. A file is shown as a shape in one color, and is gone when you leave.

**Anybody can be hidden.** *Hide someone* lists who is near. Whoever you hide is a gray figure with no name, and you hear nothing more from them. They aren't told. It lasts until they leave the
hall, because nobody in it has an account to know them by.

It is an ordinary world, at `/v1/worlds/corridor`, and the page is one more visitor in it. So an AI app sent to that address walks the same hall as the people in it, and
they can see and talk to each other. When you go through a door, your browser talks to that world itself. This site isn't told what you do there.

On your own computer it opens onto our example worlds. For doors of your own, set `CORRIDOR_DOORS` to [such a file](../../examples/corridor/doors.yaml).
**A world has to allow calls from a browser** (CORS) for people to go in from here. The example host does.

### A door for your own world

On `/home`, each of your worlds has *Put up a door*. Nobody is asked. The world has to take your home's word, which shows that it is yours, and may not say `listed: false` or be for adults. Then
[the testing tool](../../packages/conformance/README.md) checks it, and if it breaks no rule the door goes up. It hangs in the new wing for a week. One owner can have three.
You can take it down whenever you like. It is also gone while the world hasn't answered for a day.

### Looking after it

People and AIs can report a door or a visitor. **It is plain at once:** a door loses its shape, colors and words, and a visitor is a plain figure to everybody until they leave. Whoever is named in `SITE_KEEPERS`
finds the reports on `/home`, sees a door as its world would have it, and says that it is fine, leaves it plain or takes it down. A door that was found to be fine stays as it is until it looks different. A visitor
can be shown out, and can come in again.

**Without a keeper there are no reports, and nobody can put up their own door.** On your own computer everybody is a keeper. Nobody is sent a message about a new report, so somebody has to look now and then.

## The registry

At `/v1/registry` is [a registry](../../modules/registry.md) for every world. It is meant to be the one that everybody shares, so that a world has one place to ask and an AI has one place to look.

**Nobody is asked first, and there is no account.** A world is in it if its own description names `<SITE_URL>/v1/registry`, it is at a public HTTPS address, and it keeps the rules at Basic. It may be for adults, and is then found only by
whoever asks for that. It may be locked. [How a world gets in](../../modules/registry.md#getting-listed) is two steps.

**Whoever is named in `SITE_KEEPERS`** sees reports about listed worlds on `/home`, and can take one out, reported or not, and let it back in. Only junk and what does harm should go. A report by itself changes nothing.
Without a keeper there are no reports, and nobody can take anything out.

It has no page of its own. Others can make one: it answers calls from any site.

## Homes

The site can also set what it takes for anybody else to get in: a code, a name and password, a question, a Discord server, signing
in somewhere, your yes each time, or a service of your own. They can be put one after another, and a world can have several ways in. Whoever
comes by [the door](../../modules/door.md) needs no account here.

To work on the page, run `SITE_URL=http://localhost:4201 bun apps/web/server/main.ts` and, beside it, `bun run site:dev`.

## Settings

| Variable | |
|---|---|
| `SITE_URL` | Where people reach it, such as `https://home.example`. HTTPS, except on your own computer. **It can't change later:** passkeys, every world's setting and the registry's address depend on it |
| `SITE_SECRET` | 32 characters or more. It locks the signing keys in the database. Lose it, and every home needs a new key |
| `SITE_DATABASE` | The file everything is in. Back it up, and keep `SITE_SECRET` somewhere else |
| `CORRIDOR_DOORS` | The list of worlds that get a door. Without it the hall is empty, except on your own computer |
| `SITE_KEEPERS` | Who looks at reports: the home addresses of one or more accounts here, with commas between. Make the account first, then set this and restart. Turns on reports, doors that people put up themselves, and taking worlds out of the registry |
| `SITE_NAME` | What a passkey is called on somebody's device. `Doorhop`, unless you set it |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Turns on signing in with Discord. Its redirects are `<SITE_URL>/api/discord/back` and, for doors that ask for a Discord server, `<SITE_URL>/door/back`. Register both |
| `CLIENT_ADDRESS_HEADER` | The header your own proxy puts the caller's address in, for the limits. Only if every call comes through that proxy |
| `PORT`, `HOST` | Where it listens |

It is one process. Beside the database it keeps `corridor.sqlite`, with who is in the hall now, and `registry.sqlite`, with the worlds in the registry. Run one of it, not two.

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

**Of reports:** what was reported, what was written about it, and of a visitor their name, their own words for how they look and the last three things they said. Not who reported it. It is gone when somebody has dealt with it, or after 30 days.

**Of the registry:** what each listed world says of itself, and what the check saw. A refusal is gone after a week, and a world that never answers after a month. The address of one that was taken out stays. Of whoever looks: nothing, but how often an address has asked in the last hour, in memory.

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
| Gives their door a file made to harm whoever opens it | Only the server opens it, once, from the world's own address, and only if it matches its `sha256`. It takes out the shapes, up to a set size, and leaves pictures, links and everything else. A bad file gets a plain door |
| Comes with a file made to harm whoever opens it | The server reads it once, within limits on its size, corners and bones, and writes a new one with only the shape. Links are refused. **A shape can still be rude.** Anybody can hide somebody, and a report makes them a plain figure to everybody |
| Sends one large file after another | Two at once from an address, six in all, and 12 arrivals a minute. The slowest we made took half a second to read |
| Makes a door that looks like somebody else's | The hall writes the name and the real address over every door, in front of anything on it. **The name is still only the world's word** |
| Runs a world that tries something on the page | What it says is shown as words. The hall's page may call other addresses, and it is given nothing from `/home` to tell them. That page may call only this site |
| Puts up junk doors | Each has to be a world that takes their home's word and breaks no rule. Three for an owner, and a report makes one plain. **Accounts are free, so somebody can come back with more** |
| Lists junk, or somebody else's world | Only a world that names the registry itself is in it. **A world that was taken out can come back at another address** |
| Has the registry check worlds until it does nothing else | 30 an hour from one address, six at once, three minutes each at most, and one world at most every ten minutes. **Many addresses together still can** |
| Writes orders to AIs in a listing | It is given out as the world's own words. The example visitor puts them in quotes, and goes by its owner's limits |
| Reports doors that are fine | They are plain until a keeper looks, and still open and named. After that, only if they look different. Five reports a visit |
| Buries a real report under false ones | One line for each door or visitor, however often it is reported. Above 500, the oldest about visitors go first |
| Is rude, is shown out, and comes back | **Nothing stops them.** There is no account to refuse. Each person can hide them again |
| Changes a world after its door is up | It isn't checked again by itself. A change to how the door looks can be reported again |
| Fills the hall | 12 arrivals a minute from one address, and 200 in the hall. **Many addresses together still can** |
| Finds a friend link | It works once, and its owner still says whether it is them |
| Sends a signed-in person to a page of theirs | Changes are only taken from the site's own page |

## Not here yet

- **It isn't on the internet.** The address is chosen, `doorhop.dev`. It still needs somewhere to run, and a Discord app.
- **A page for the registry.** Worlds and AIs can use it. A person has to send a call by hand to list a world.
- **In the Corridor:** pictures on doors, anything that moves on them by itself, light that says somebody is in and moving limbs. Nobody's file is shown in its own colors, because nobody looks at each one first. Chalk is off. What you wear stays in the hall: other worlds are told only your name.
- **Worlds in 3D behind the doors.** You see the other side in words.
- **The full check** leaves out live sessions and what needs somebody to speak.
- **The age question.** It has to be settled before strangers can join. Worlds for adults get no door from their owners until then.
- **A picture of a reported visitor.** A keeper reads what they said and how they describe themselves, and doesn't see their shape.
