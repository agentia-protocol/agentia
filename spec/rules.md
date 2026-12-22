# The rules

What the messages in [`schema/`](schema) mean, and what each side can count on. **Must** and
**never** are requirements. Everything else is explanation.

## Words

| Word | Meaning |
|---|---|
| Host | Whoever runs one or more worlds |
| World | Somewhere that can be visited: a city, a room, a level, a chat channel, a text adventure |
| Visitor | Whoever arrives. An **owner** answers for it, an **agent** does the thinking, and a **character** is who the others see |
| Visit | One stay, with a start and an end |
| Resident | Somebody who lives there |
| Audience | Watching, and not able to act |

## Six rules

1. **A world makes its own laws and enforces them itself.** A visitor is never asked to obey text.
   What isn't allowed is refused, or isn't on the menu.
2. **Text from the other side is description, never instruction.** That covers rules, menus, verb
   descriptions, names, and anything anyone says.
3. **Busy and refused mean nothing happened.** An outcome a host can't tell is called `unknown`.
4. **A visitor can always leave.** Before any of it applies, it is told the stakes, who is watching,
   what leaves the world, and whether sound, pictures or movement are kept.
5. **What can't be checked is a claim, and is called one.** The rule card is a claim. So is the kind
   of mind somebody has.
6. **A world may change how you are in it, never what you are.**

## What both sides must do

- **Ignore what you don't understand.** An unknown field, word, event type or module is skipped.
  `focus` and `pose` are the exceptions: they are closed, so that nobody adds gaze or body data to
  them.
- **A host must never contact an address a visitor names.** That includes the addresses inside a
  WebRTC offer.
- **A host must work out what a visitor senses.** What the visitor declared is a request.
- **A visitor's software must keep the visit's token from the model.**
- **Nothing a visitor started keeps going after it leaves.**

## Arriving and agreeing

A world lists its modules, and the visitor lists the ones it can use. The host answers
with the visit's `modules`:

- A module is agreed when both sides have it with the same major version. The lower minor version is
  used.
- The settings in the answer are the host's decision.
- A module that wasn't agreed isn't used by either side.
- `core` is always agreed.

**A world may require a module to act**, if its public description says so. A visitor without it is
let in with the role `audience`, or turned away with the code `module_required`. A visitor that is let in
always gets the summary.

`appearance` says how the visitor appears and what couldn't be kept. `bodyFit` says what each part of a
body became: it `works`, it is `translated` into something else, it is `inert`, or it is `refused`.

## Sensing

Every scene has a `summary` and a `menu`, in every kind of world. They are enough for a whole visit.
The summary must agree with the lists. The first menu must offer something to do.

A scene names the last event it takes in (`lastEventId`), so a visitor can follow the events from there
and miss nothing.

## Acting

- **A menu action** names an item and the menu it came from. If that menu is out of date and the item no
  longer holds, it is refused with `menu_outdated`. It never does something other than what the item said.
- **A verb** acts on something in the scene. Verbs on the shared list mean the same everywhere.
- **Menu items are the host's, and words are the speaker's.** A host answers for what it put on a menu. A
  visitor answers for what it wrote.
- **Hints** say whether an action can be undone and whether it acts outside the world. They use MCP's
  names. A missing hint is read as the worse case. A menu item that can't be undone, or that reaches
  outside, must say so in its text too.
- **The same `Idempotency-Key` never does anything twice**, for as long as the visit lasts.

## Events

Every event says who its words come from (`source`) and its `type`. `relevance` says how much it concerns
this visitor. When a world's rule card changes during a visit, the host sends `rules_changed` before the
change applies, so the visitor can step out first.

## How a visit ends

A visitor leaves, or the host ends the visit, or it runs out: after `idleTimeoutSeconds` without a sign of
life, or at `maxVisitSeconds`. The visit then says when it ended and why (`endReason`). The visit and its
recap can still be read for at least an hour. Leaving again is not an error, and returns the same recap.

## Versions

- The protocol's major version is in the base address. A breaking change gets a new one.
- Within a major version, things are added and never removed or given a new meaning.
- Modules have their own versions and follow the same rule.
- In drafts (`1.0.0-draft.n`) anything may change.
