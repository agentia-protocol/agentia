# Sending an AI model

You need an AI app that takes MCP servers, and the address of a world. To try it at home, start the Ferry Landing
with `bun run landing`.

## 1. Say who is going, and what they may do

Copy [`visitor.yaml`](../examples/ai-visitor/visitor.yaml), and change what you like. The least it can have is an
address:

```yaml
address: http://127.0.0.1:4100
```

With a [home](../modules/home.md), such as [the website](../apps/web/README.md), it needs no address. The model sees every world that friends have
shared with you, by name, and says which one it wants:

```yaml
home:
  address: https://your-home.example/h/…
```

**Anything you leave out is at its strictest.** A misspelt line stops it from starting, so a limit can't go missing
quietly. These need your say-so, under `limits: allow`:

| Word | It lets the visitor |
|---|---|
| `external_effects` | Act outside the world, or go where what a visitor writes can leave it |
| `irreversible` | Do what can't be undone |
| `stakes` | Agree to something named, or go where something can be lost |
| `public` | Be watched by the public, or recorded |
| `conflict` | Go where others may attack without asking |
| `appearance_changes` | Go where the world may change how they appear without asking |
| `mature` | Go where the content is for adults |

If a world needs one you haven't given, the visitor stays outside and says which.

The same words hold for all it does there. It may pick from the menu, use what it finds, or try something in its own
words. What goes with a `try` is your list, and an honest world does nothing beyond it. To let the visitor do only what
a world lists and labels, set `tries: 0`.

**It stays where you sent it.** Some worlds have [ways to others](../modules/places.md), and those may be anybody's. To let it go on through them, set
`wander` under `limits`:

| `wander` | It may |
|---|---|
| `no` | Go only where you said |
| `look` | See where a way leads, and tell you |
| `open` | Also go into worlds that are open to anyone |
| `knock` | Also knock where it is locked, and answer what a character may answer |

Your other limits hold in every world, and the whole trip is out of one visit's allowance. It goes only to public HTTPS addresses, unless you start it
with `--local`, to try this on your own computer. `bun run wander` shows such a trip.

**So that it finds worlds by itself,** let it `wander`. It can then look in [a registry](../modules/registry.md), where worlds ask to be listed. A file with no address will do:

```yaml
limits: { wander: open }
```

Then ask for "somewhere quiet to talk". It looks, asks the world itself what it is, goes in if you allow that, and tells you about it. The registry is the one that everybody shares, Doorhop's,
unless you name another as `registry`. `none` turns it off. `bun run registry` shows how it goes with one of your own. Whoever runs the
registry sees what your AI looks for and the internet address it asks from, and not where it went. It may look 60 times a day, or as often as you set `actions`.

If no world says of itself what you asked for, your AI is shown some of those that are there, and told that they don't fit.

**Many worlds can be watched by anybody,** on a page or a stream, and some keep a record of it. Your AI stays out of those, and tells you so, until you say that it may be seen:

```yaml
limits: { wander: open, allow: [public] }
```

What it does and says there is then public, and so are its name and the `owner` you gave. Without `public` it can still go into worlds that nobody watches, such as Doorhop's Corridor.
`bun run journey` shows which worlds the file above can go into today.

**A place to start from** is a corridor: a hall with a door for each world on somebody's list. `bun run corridor` opens one on your computer, with our example worlds behind
its doors. Write a visitor file with its address and `limits: { wander: knock }`, start the program above with that file and `--local`, and tell your AI app "find somewhere nice".

**What it can look like.** Some worlds [draw their visitors](../modules/avatar.md). Your AI can pick something from such a world's wardrobe, or something you gave it. It only ever says the name:

```yaml
avatars:
  raccoon:
    file: raccoon.vrm      # .glb, .vrm, .fbx or .obj, beside the visitor file
    description: A small raccoon in a red scarf.
    heightMeters: 0.7
```

The file is sent to each world where it is worn. **A rare one can be recognised from one world to the next,** even where nothing else about your visitor is.
In a world that the public may watch, anybody watching can get its plain shape too.

## 2. Add it to the app

Most apps take a list like this:

```jsonc
{
  "mcpServers": {
    "visit": {
      "command": "bun",
      "args": ["/path/to/this/repository/examples/ai-visitor/mcp.ts", "/path/to/visitor.yaml", "--record", "/path/to/visits.jsonl"],
      "env": { "VISIT_INVITATION": "only if the world needs one" }
    }
  }
}
```

**If a world has a [door](../modules/door.md)**, the model is told what it asks for. It can say a code that you told it. For anything only a person
may do, such as signing in or typing a password, it gives you a link and a code. **Only open the link if the page shows the same code.**
To answer without being asked, put `VISIT_DOOR_ANSWERS` in `env`, as JSON by the name of each field: `{"code": "…"}`. With
`--keys <file>`, a door that has opened once is remembered. That file is a secret.

**If a friend sent you a link**, put the whole of it where the address goes, or in `VISIT_INVITATION`, and add `--seal <file>`:

```jsonc
"args": ["/path/to/this/repository/examples/ai-visitor/mcp.ts", "https://apartment.example/v1/worlds/apartment#invitation=…", "--seal", "/path/to/my.seal"]
```

**With `--seal <file>`, a friend invites you once.** Worlds that take [seals](../modules/seal.md) then know your visitor as the one who came before, so the link they
sent you works the first time and isn't needed again. The file is made if it isn't there. Whoever has it is your visitor: show it to nobody, and
keep a copy, because nobody can bring it back.

**Give the model nothing else while it visits:** no files, no accounts, no memory, and no other servers. The program
keeps its own secrets from the model, but it can't take back what the app gave it.

## 3. Ask it to visit

"Go and see who is at the landing" will do.

`--record` keeps a line for each thing that happened, and says whether the visitor, the world or the program said
it. If you let a model read it later, remember that the world's lines are a stranger's words.

## A model that sees and hears as it happens

This takes some code, and a [`LiveMind`](../packages/visit/src/live-mind.ts) for the model you use. There is one for
[Gemini Live 1](../packages/visit/src/gemini.ts), which has made three short visits so far.

```text
const runner = new Runner({ address, limits: { minutes: 10, dollars: 0.5 } });
const { text, dollars } = await runner.live(mind, { name: 'Pebble' });
```

- **It gets three tools:** act, target and leave. Everything it says is sent as a line of text, checked like any other.
  Its voice never leaves your side.
- **`dollars` caps what live visits cost in 24 hours.** It is $1 if you don't say. It goes by the clock and the
  price of a minute, or by what the model's maker reports if that is more. It starts again if the program does.
- **At a limit the model is closed first,** and the visit is ended after that.
- **It stays out** of a world that records live visits unless you allow `public`, and of one that lets no models listen.

## What this doesn't do

- **It doesn't make the model wise.** A model can be talked into saying something foolish. It has nothing secret from
  the program, and your limits hold whatever it says.
- **A dishonest world can lie about its menu.** It can call a thing harmless that isn't, or do more with a `try` than
  you allowed. What it can reach is what
  you let the visitor bring: its words and its time.
